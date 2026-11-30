import { createHash } from "node:crypto"
import type { Segment } from "../transcripts/feedTranscript.js"

/// Pure helpers for the search benchmark corpus: no network, no files, so
/// every rule is unit tested. The builder script does the downloading and
/// writing, and only calls into this file for decisions.
///
/// A search engine does not index whole episodes. A one hour episode matches
/// almost any query, so the result would be useless to a learner. Instead each
/// transcript is cut into passages of about PASSAGE_TARGET_WORDS words, and a
/// passage is the unit every engine indexes, ranks, and gets scored on.

export const PASSAGE_TARGET_WORDS = 80
export const PASSAGE_MAX_SECONDS = 60

export interface Passage {
  id: string
  feed: string
  episodeId: string
  start: number
  end: number
  text: string
}

export interface ManifestEpisode {
  id: string
  feed: string
  episodeKey: string
  title: string
  publishedAt: string | null
  passages: number
  words: number
  textHash: string
}

/// What gets committed to git: which episodes are in the corpus and a hash of
/// their text, but never the transcript text itself, which belongs to the
/// publishers. Anyone can rebuild the same corpus from the public feeds and
/// check the hashes match.
export interface CorpusManifest {
  builtAt: string
  passageTargetWords: number
  passageMaxSeconds: number
  feeds: { key: string; url: string; title: string }[]
  episodes: ManifestEpisode[]
}

function sha1(text: string): string {
  return createHash("sha1").update(text).digest("hex")
}

export function countWords(text: string): number {
  const trimmed = text.trim()
  if (trimmed === "") {
    return 0
  }
  return trimmed.split(/\s+/).length
}

/// Feed guids can be long URLs full of slashes, so the id is a short hash of
/// the guid, prefixed by the feed key to keep it readable in results.
export function episodeIdFor(feed: string, episodeKey: string): string {
  return `${feed}-${sha1(episodeKey).slice(0, 12)}`
}

/// Joins timed segments into passages. A passage ends once it reaches
/// targetWords, or when the next segment would stretch it past maxSeconds, so
/// slow speech still gives passages a listener can jump to. A short leftover
/// at the end is folded into the last passage instead of standing alone.
export function toPassages(
  feed: string,
  episodeId: string,
  segments: Segment[],
  targetWords = PASSAGE_TARGET_WORDS,
  maxSeconds = PASSAGE_MAX_SECONDS
): Passage[] {
  const groups: Segment[][] = []
  let current: Segment[] = []
  let currentWords = 0

  for (const segment of segments) {
    const words = countWords(segment.text)
    if (words === 0) {
      continue
    }

    const first = current[0]
    if (first !== undefined && segment.end - first.start > maxSeconds) {
      groups.push(current)
      current = []
      currentWords = 0
    }

    current.push(segment)
    currentWords += words

    if (currentWords >= targetWords) {
      groups.push(current)
      current = []
      currentWords = 0
    }
  }

  if (current.length > 0) {
    const last = groups[groups.length - 1]
    if (last !== undefined && currentWords < targetWords / 4) {
      last.push(...current)
    } else {
      groups.push(current)
    }
  }

  const passages: Passage[] = []
  for (const group of groups) {
    const first = group[0]
    const last = group[group.length - 1]
    if (first === undefined || last === undefined) {
      continue
    }
    passages.push({
      id: `${episodeId}-${String(passages.length).padStart(4, "0")}`,
      feed,
      episodeId,
      start: first.start,
      end: last.end,
      text: group.map((segment) => segment.text).join(" "),
    })
  }
  return passages
}

/// Hashes the text of an episode's passages in order. If a publisher edits a
/// transcript, the hash changes and the builder warns that labeled queries
/// for that episode may no longer be right.
export function textHashFor(passages: Passage[]): string {
  return sha1(passages.map((passage) => passage.text).join("\n"))
}

/// The first build picks episodes from the live feeds. After that, the
/// committed manifest pins the corpus, so new episodes a show publishes next
/// week never change benchmark results. Passing refresh rebuilds from scratch.
export function pickEpisodeKeys(
  feed: string,
  liveKeys: string[],
  manifest: CorpusManifest | null,
  refresh: boolean,
  limit: number | null
): { keys: string[]; missing: string[] } {
  if (manifest === null || refresh) {
    let keys = liveKeys
    if (limit !== null) {
      keys = keys.slice(0, limit)
    }
    return { keys, missing: [] }
  }

  const pinned = manifest.episodes
    .filter((episode) => episode.feed === feed)
    .map((episode) => episode.episodeKey)
  const live = new Set(liveKeys)
  return {
    keys: pinned.filter((key) => live.has(key)),
    missing: pinned.filter((key) => !live.has(key)),
  }
}