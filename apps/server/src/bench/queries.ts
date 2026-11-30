import { countWords, type Passage } from "./corpus.js"

/// Pure helpers for the labeled query set: seeded sampling, validation, and a
/// check for queries that copy their passage word for word. No files or
/// network, so every rule is unit tested.
///
/// What gets committed (queries.json) is the query text and passage ids only.
/// The passage text stays in bench-data, which is gitignored.

export interface LabeledQuery {
  id: string
  feed: string
  /// The passage the query was written from
  sourcePassageId: string
  /// What a learner would type. Empty until a person writes it.
  query: string
  /// Every passage that answers the query. Starts as the source passage, and
  /// pooling adds others the engines find that also answer it.
  relevant: string[]
}

export interface QuerySet {
  seed: number
  perFeed: number
  queries: LabeledQuery[]
}

/// Passages shorter than this are usually an intro or an outro line, which
/// no learner would search for
export const MIN_SAMPLE_WORDS = 40

/// Above this share of a query's content words appearing in its passage, the
/// query mostly copies the passage, which unfairly favors keyword search
export const MAX_OVERLAP = 0.6

/// Boilerplate detection. Shows repeat the same sponsor reads, intros, and
/// sign offs in nearly every episode. A run of SHINGLE_WORDS words that shows
/// up in BOILERPLATE_MIN_EPISODES or more episodes of the same show is
/// boilerplate, and a passage that is mostly boilerplate is never sampled,
/// since no learner searches for an ad read.
export const SHINGLE_WORDS = 8
export const BOILERPLATE_MIN_EPISODES = 5
export const MAX_BOILERPLATE_SHARE = 0.3

/// 32 bit FNV-1a hash. Storing a number per shingle instead of the text keeps
/// a corpus of millions of shingles small in memory. A rare collision only
/// makes one passage look a little more repeated than it is.
function hashText(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function shingleHashes(text: string, size = SHINGLE_WORDS): number[] {
  const words = text.toLowerCase().match(/[a-z0-9']+/g) ?? []
  const hashes: number[] = []
  for (let i = 0; i + size <= words.length; i++) {
    hashes.push(hashText(words.slice(i, i + size).join(" ")))
  }
  return hashes
}

/// The shingles that appear in at least minEpisodes different episodes of one feed
export function findBoilerplate(
  passages: Passage[],
  minEpisodes = BOILERPLATE_MIN_EPISODES,
  size = SHINGLE_WORDS
): Set<number> {
  const episodesPerShingle = new Map<number, number>()
  const byEpisode = new Map<string, Passage[]>()
  for (const passage of passages) {
    const list = byEpisode.get(passage.episodeId) ?? []
    list.push(passage)
    byEpisode.set(passage.episodeId, list)
  }

  for (const episodePassages of byEpisode.values()) {
    /// Count each shingle once per episode, however often the episode repeats it
    const seen = new Set<number>()
    for (const passage of episodePassages) {
      for (const hash of shingleHashes(passage.text, size)) {
        seen.add(hash)
      }
    }
    for (const hash of seen) {
      episodesPerShingle.set(hash, (episodesPerShingle.get(hash) ?? 0) + 1)
    }
  }

  const boilerplate = new Set<number>()
  for (const [hash, episodes] of episodesPerShingle) {
    if (episodes >= minEpisodes) {
      boilerplate.add(hash)
    }
  }
  return boilerplate
}

/// Share of a passage's shingles that are boilerplate, from 0 to 1
export function boilerplateShare(text: string, boilerplate: Set<number>, size = SHINGLE_WORDS): number {
  const hashes = shingleHashes(text, size)
  if (hashes.length === 0) {
    return 0
  }
  let repeated = 0
  for (const hash of hashes) {
    if (boilerplate.has(hash)) {
      repeated += 1
    }
  }
  return repeated / hashes.length
}

/// mulberry32: a tiny seeded random number generator. Math.random cannot be
/// seeded, and the same seed must always give the same sample.
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/// Fisher Yates shuffle on a copy, driven by the seeded generator
export function shuffle<T>(items: T[], random: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const a = copy[i] as T
    copy[i] = copy[j] as T
    copy[j] = a
  }
  return copy
}

export interface SampleResult {
  sample: Passage[]
  /// Per feed, how many passages were left out as mostly boilerplate
  skippedBoilerplate: Map<string, number>
}

/// Picks perFeed passages from every feed, at most one per episode, so one
/// long episode can never fill a show's whole share. Feeds are sampled
/// separately because one show is about 94% of the corpus, and a plain random
/// sample would describe only that show. Short passages and passages that are
/// mostly boilerplate are never picked.
export function samplePassages(passages: Passage[], perFeed: number, seed: number): SampleResult {
  const random = seededRandom(seed)
  const feeds = [...new Set(passages.map((p) => p.feed))].sort()
  const picked: Passage[] = []
  const skippedBoilerplate = new Map<string, number>()

  for (const feed of feeds) {
    const feedPassages = passages.filter((p) => p.feed === feed)
    const boilerplate = findBoilerplate(feedPassages)
    let skipped = 0
    const candidates = feedPassages.filter((p) => {
      if (countWords(p.text) < MIN_SAMPLE_WORDS) {
        return false
      }
      if (boilerplateShare(p.text, boilerplate) > MAX_BOILERPLATE_SHARE) {
        skipped += 1
        return false
      }
      return true
    })
    skippedBoilerplate.set(feed, skipped)

    const usedEpisodes = new Set<string>()
    let count = 0
    for (const passage of shuffle(candidates, random)) {
      if (count === perFeed) {
        break
      }
      if (usedEpisodes.has(passage.episodeId)) {
        continue
      }
      usedEpisodes.add(passage.episodeId)
      picked.push(passage)
      count += 1
    }
  }
  return { sample: picked, skippedBoilerplate }
}

export function queryIdFor(index: number): string {
  return `q${String(index + 1).padStart(3, "0")}`
}

/// The empty template a person fills in, one entry per sampled passage
export function templateFor(sample: Passage[], seed: number, perFeed: number): QuerySet {
  return {
    seed,
    perFeed,
    queries: sample.map((passage, index) => ({
      id: queryIdFor(index),
      feed: passage.feed,
      sourcePassageId: passage.id,
      query: "",
      relevant: [passage.id],
    })),
  }
}

/// Common words that carry no meaning on their own. Only used to measure
/// copying, so a short list is enough.
const STOPWORDS = new Set(
  (
    "a an and are as at be but by can do does did for from has have how i if in into is it its " +
    "me my no not of on or our so than that the their them then there these they this to " +
    "up was we were what when where which who why will with would you your about"
  ).split(" ")
)

export function contentWords(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9']+/g) ?? []
  return words.filter((word) => !STOPWORDS.has(word))
}

/// Share of the query's distinct content words that also appear in the passage
export function overlapWith(query: string, passageText: string): number {
  const queryWords = new Set(contentWords(query))
  if (queryWords.size === 0) {
    return 0
  }
  const passageWords = new Set(contentWords(passageText))
  let shared = 0
  for (const word of queryWords) {
    if (passageWords.has(word)) {
      shared += 1
    }
  }
  return shared / queryWords.size
}

export interface QueryProblem {
  id: string
  kind: "error" | "warning"
  message: string
}

/// Checks the filled in set against the corpus. Errors make the set unusable
/// (missing text, unknown passage, duplicates). Warnings point at queries
/// worth rewording but do not block.
export function validateQuerySet(set: QuerySet, passages: Map<string, Passage>): QueryProblem[] {
  const problems: QueryProblem[] = []
  const seenIds = new Set<string>()
  const seenText = new Map<string, string>()

  for (const q of set.queries) {
    if (seenIds.has(q.id)) {
      problems.push({ id: q.id, kind: "error", message: "duplicate query id" })
    }
    seenIds.add(q.id)

    const text = q.query.trim()
    if (text === "") {
      problems.push({ id: q.id, kind: "error", message: "query is empty" })
    } else {
      const key = text.toLowerCase()
      const other = seenText.get(key)
      if (other !== undefined) {
        problems.push({ id: q.id, kind: "error", message: `same text as ${other}` })
      } else {
        seenText.set(key, q.id)
      }
    }

    if (!q.relevant.includes(q.sourcePassageId)) {
      problems.push({ id: q.id, kind: "error", message: "relevant list is missing the source passage" })
    }
    for (const passageId of q.relevant) {
      if (!passages.has(passageId)) {
        problems.push({ id: q.id, kind: "error", message: `unknown passage ${passageId}` })
      }
    }

    const source = passages.get(q.sourcePassageId)
    if (text !== "" && source !== undefined) {
      const overlap = overlapWith(text, source.text)
      if (overlap > MAX_OVERLAP) {
        problems.push({
          id: q.id,
          kind: "warning",
          message: `${Math.round(overlap * 100)}% of its words are in the passage. Try your own words.`,
        })
      }
    }
  }
  return problems
}