/// Pure scoring functions for the search benchmark. No files, no timing, so
/// every number in the results can be checked by a unit test.
///
///   recall@k  share of a query's relevant passages that appear in the top k.
///             "Did the learner's passage show up on the first page at all?"
///   MRR@k     mean of 1 / rank of the first relevant passage, or 0 if none
///             is in the top k. Rewards putting the answer first, not tenth.

export function recallAtK(retrieved: string[], relevant: string[], k: number): number {
  if (relevant.length === 0) {
    return 0
  }
  const top = new Set(retrieved.slice(0, k))
  let found = 0
  for (const id of relevant) {
    if (top.has(id)) {
      found += 1
    }
  }
  return found / relevant.length
}

/// 1-based rank of the first relevant result within the top k, or null
export function firstRelevantRank(retrieved: string[], relevant: string[], k: number): number | null {
  const wanted = new Set(relevant)
  const limit = Math.min(k, retrieved.length)
  for (let i = 0; i < limit; i++) {
    if (wanted.has(retrieved[i] as string)) {
      return i + 1
    }
  }
  return null
}

export function reciprocalRank(retrieved: string[], relevant: string[], k: number): number {
  const rank = firstRelevantRank(retrieved, relevant, k)
  if (rank === null) {
    return 0
  }
  return 1 / rank
}

export function mean(values: number[]): number {
  if (values.length === 0) {
    return 0
  }
  let total = 0
  for (const value of values) {
    total += value
  }
  return total / values.length
}

/// Nearest rank percentile: p50 is the middle value, p95 the value that 95%
/// of measurements are at or below. Returns 0 for no measurements.
export function percentile(values: number[], p: number): number {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil((p / 100) * sorted.length)
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1))
  return sorted[index] as number
}

/// Passage ids look like "<episodeId>-<four digit index>", for example
/// "buzzcast-3f2a91c0b7d4-0012". Returns null for an id in any other shape.
export function parsePassageId(id: string): { episodeId: string; index: number } | null {
  const dash = id.lastIndexOf("-")
  if (dash <= 0) {
    return null
  }
  const index = Number(id.slice(dash + 1))
  if (!Number.isInteger(index) || index < 0) {
    return null
  }
  return { episodeId: id.slice(0, dash), index }
}

/// Decides whether a retrieved passage counts as finding a labeled one
export type Match = (retrievedId: string, relevantId: string) => boolean

export const exactMatch: Match = (retrievedId, relevantId) => retrievedId === relevantId

/// Passages are cut every 80 or so words, so an answer can start at the end
/// of one passage and run into the next. A learner sent to the passage just
/// before or after still hears the answer, so this counts as found.
export const neighborMatch: Match = (retrievedId, relevantId) => {
  const a = parsePassageId(retrievedId)
  const b = parsePassageId(relevantId)
  if (a === null || b === null) {
    return retrievedId === relevantId
  }
  return a.episodeId === b.episodeId && Math.abs(a.index - b.index) <= 1
}

/// The loosest reading: the right episode, anywhere in it
export const sameEpisodeMatch: Match = (retrievedId, relevantId) => {
  const a = parsePassageId(retrievedId)
  const b = parsePassageId(relevantId)
  if (a === null || b === null) {
    return retrievedId === relevantId
  }
  return a.episodeId === b.episodeId
}

/// 1 when any of the top k matches any relevant passage, else 0
export function hitAtK(retrieved: string[], relevant: string[], k: number, match: Match): number {
  const top = retrieved.slice(0, k)
  for (const retrievedId of top) {
    for (const relevantId of relevant) {
      if (match(retrievedId, relevantId)) {
        return 1
      }
    }
  }
  return 0
}

export interface QueryResult {
  queryId: string
  feed: string
  retrieved: string[]
  relevant: string[]
  latenciesMs: number[]
}

export interface Summary {
  queries: number
  recallAt10: number
  mrrAt10: number
  /// The passage before or after the labeled one also counts
  neighborHitAt10: number
  /// Any passage from the labeled episode counts
  episodeHitAt10: number
  /// How often the labeled passage is anywhere in the top 100: close or nowhere near
  recallAt100: number
  p50Ms: number
  p95Ms: number
}

export const CUTOFF = 10
export const DEEP_CUTOFF = 100

/// "retrieved" holds the top DEEP_CUTOFF results, so the top 10 metrics and
/// recall@100 come from the same ranking
export function summarize(results: QueryResult[]): Summary {
  const latencies = results.flatMap((r) => r.latenciesMs)
  return {
    queries: results.length,
    recallAt10: mean(results.map((r) => recallAtK(r.retrieved, r.relevant, CUTOFF))),
    mrrAt10: mean(results.map((r) => reciprocalRank(r.retrieved, r.relevant, CUTOFF))),
    neighborHitAt10: mean(results.map((r) => hitAtK(r.retrieved, r.relevant, CUTOFF, neighborMatch))),
    episodeHitAt10: mean(results.map((r) => hitAtK(r.retrieved, r.relevant, CUTOFF, sameEpisodeMatch))),
    recallAt100: mean(results.map((r) => recallAtK(r.retrieved, r.relevant, DEEP_CUTOFF))),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
  }
}