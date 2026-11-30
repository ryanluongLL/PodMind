import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import Parser from "rss-parser"
import { episodeKeyFor, transcriptLinks } from "../scrapers/rss.js"
import { pickTranscript, type Segment } from "../transcripts/feedTranscript.js"
import { downloadTranscript } from "../transcripts/downloadTranscript.js"
import { BENCH_FEEDS } from "./feeds.js"
import {
  PASSAGE_MAX_SECONDS,
  PASSAGE_TARGET_WORDS,
  countWords,
  episodeIdFor,
  pickEpisodeKeys,
  textHashFor,
  toPassages,
  type CorpusManifest,
  type ManifestEpisode,
  type Passage,
} from "./corpus.js"

/// Builds the search benchmark corpus from the feeds in feeds.ts.
///
///   npm run bench:corpus --workspace server                 rebuild the pinned corpus
///   npm run bench:corpus --workspace server -- --refresh    pick episodes again from the live feeds
///   npm run bench:corpus --workspace server -- --limit=20   at most 20 episodes per feed (only with a new pick)
///
/// Output:
///   bench-data/corpus.jsonl          one passage per line (gitignored, publisher text)
///   bench-data/transcripts/*.json    downloaded transcripts, so reruns skip the network (gitignored)
///   src/bench/corpus-manifest.json   episode ids and text hashes (committed)

const SERVER_ROOT = path.resolve(import.meta.dirname, "../..")
const DATA_DIR = path.join(SERVER_ROOT, "bench-data")
const TRANSCRIPT_DIR = path.join(DATA_DIR, "transcripts")
const CORPUS_FILE = path.join(DATA_DIR, "corpus.jsonl")
const MANIFEST_FILE = path.join(import.meta.dirname, "corpus-manifest.json")

/// Pause between downloads, so a rebuild never hammers a small podcast host
const POLITE_DELAY_MS = 300

interface RawTranscriptTag {
  $?: { url?: string; type?: string; language?: string }
}

interface CustomItem {
  transcripts?: RawTranscriptTag[]
}

const parser = new Parser<Record<string, unknown>, CustomItem>({
  customFields: {
    item: [["podcast:transcript", "transcripts", { keepArray: true }]],
  },
})

function parseArgs(argv: string[]): { refresh: boolean; limit: number | null } {
  let refresh = false
  let limit: number | null = null
  for (const arg of argv) {
    if (arg === "--refresh") {
      refresh = true
    } else if (arg.startsWith("--limit=")) {
      const value = Number(arg.slice("--limit=".length))
      if (!Number.isInteger(value) || value < 1) {
        throw new Error(`--limit needs a whole number above 0, got "${arg}"`)
      }
      limit = value
    } else {
      throw new Error(`Unknown option "${arg}"`)
    }
  }
  return { refresh, limit }
}

async function readManifest(): Promise<CorpusManifest | null> {
  if (!existsSync(MANIFEST_FILE)) {
    return null
  }
  return JSON.parse(await readFile(MANIFEST_FILE, "utf8")) as CorpusManifest
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/// Reuses a transcript downloaded on an earlier run, otherwise downloads it
/// with the same code the app uses, and saves it for next time.
async function loadSegments(
  episodeId: string,
  url: string,
  format: Parameters<typeof downloadTranscript>[1]
): Promise<{ segments: Segment[]; cached: boolean } | null> {
  const cacheFile = path.join(TRANSCRIPT_DIR, `${episodeId}.json`)
  if (existsSync(cacheFile)) {
    const segments = JSON.parse(await readFile(cacheFile, "utf8")) as Segment[]
    return { segments, cached: true }
  }

  const parsed = await downloadTranscript(url, format)
  if (parsed === null) {
    return null
  }
  await writeFile(cacheFile, JSON.stringify(parsed.segments))
  return { segments: parsed.segments, cached: false }
}

async function main(): Promise<void> {
  const { refresh, limit } = parseArgs(process.argv.slice(2))
  const previous = await readManifest()
  if (previous !== null && !refresh && limit !== null) {
    throw new Error("--limit only applies to a new pick. Add --refresh to use it.")
  }

  await mkdir(TRANSCRIPT_DIR, { recursive: true })

  const manifest: CorpusManifest = {
    builtAt: new Date().toISOString(),
    passageTargetWords: PASSAGE_TARGET_WORDS,
    passageMaxSeconds: PASSAGE_MAX_SECONDS,
    feeds: [],
    episodes: [],
  }
  const corpusLines: string[] = []
  const previousHashes = new Map(previous?.episodes.map((e) => [e.id, e.textHash]) ?? [])
  let changedTranscripts = 0

  for (const feed of BENCH_FEEDS) {
    console.log(`\n[${feed.key}] reading ${feed.url}`)
    const parsedFeed = await parser.parseURL(feed.url)
    manifest.feeds.push({ key: feed.key, url: feed.url, title: parsedFeed.title ?? feed.key })

    /// Only episodes with a timed transcript can be in the corpus
    const byKey = new Map<string, (typeof parsedFeed.items)[number]>()
    for (const item of parsedFeed.items) {
      if (pickTranscript(transcriptLinks(item)) !== null) {
        byKey.set(episodeKeyFor(item), item)
      }
    }

    const { keys, missing } = pickEpisodeKeys(feed.key, [...byKey.keys()], previous, refresh, limit)
    if (missing.length > 0) {
      console.warn(`[${feed.key}] ${missing.length} pinned episodes are gone from the feed and were skipped`)
    }

    let downloaded = 0
    let fromCache = 0
    let failed = 0
    let feedPassages = 0
    let feedWords = 0

    for (const key of keys) {
      const item = byKey.get(key)
      const link = item ? pickTranscript(transcriptLinks(item)) : null
      if (!item || !link) {
        continue
      }

      const episodeId = episodeIdFor(feed.key, key)
      const loaded = await loadSegments(episodeId, link.url, link.format)
      if (loaded === null) {
        failed += 1
        continue
      }
      if (loaded.cached) {
        fromCache += 1
      } else {
        downloaded += 1
        await sleep(POLITE_DELAY_MS)
      }

      const passages: Passage[] = toPassages(feed.key, episodeId, loaded.segments)
      if (passages.length === 0) {
        failed += 1
        continue
      }

      const words = passages.reduce((sum, passage) => sum + countWords(passage.text), 0)
      const textHash = textHashFor(passages)
      const oldHash = previousHashes.get(episodeId)
      if (oldHash !== undefined && oldHash !== textHash) {
        changedTranscripts += 1
        console.warn(`[${feed.key}] transcript changed since the last build: ${item.title ?? key}`)
      }

      const episode: ManifestEpisode = {
        id: episodeId,
        feed: feed.key,
        episodeKey: key,
        title: item.title ?? "Untitled",
        publishedAt: item.isoDate ?? null,
        passages: passages.length,
        words,
        textHash,
      }
      manifest.episodes.push(episode)

      for (const passage of passages) {
        corpusLines.push(JSON.stringify({ ...passage, episodeTitle: episode.title }))
      }
      feedPassages += passages.length
      feedWords += words
    }

    console.log(
      `[${feed.key}] ${keys.length} episodes: ${downloaded} downloaded, ${fromCache} from cache, ` +
        `${failed} failed, ${feedPassages} passages, ${feedWords} words`
    )
  }

  await writeFile(CORPUS_FILE, corpusLines.join("\n") + "\n")
  await writeFile(MANIFEST_FILE, JSON.stringify(manifest, null, 2) + "\n")

  const totalWords = manifest.episodes.reduce((sum, episode) => sum + episode.words, 0)
  console.log(
    `\nCorpus: ${manifest.episodes.length} episodes, ${corpusLines.length} passages, ${totalWords} words`
  )
  console.log(`Wrote ${path.relative(SERVER_ROOT, CORPUS_FILE)} and ${path.relative(SERVER_ROOT, MANIFEST_FILE)}`)
  if (changedTranscripts > 0) {
    console.warn(`${changedTranscripts} transcripts changed. Check the labeled queries for those episodes.`)
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})