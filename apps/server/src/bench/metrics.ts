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
  p50Ms: number
  p95Ms: number
}

export const CUTOFF = 10

export function summarize(results: QueryResult[]): Summary {
  const latencies = results.flatMap((r) => r.latenciesMs)
  return {
    queries: results.length,
    recallAt10: mean(results.map((r) => recallAtK(r.retrieved, r.relevant, CUTOFF))),
    mrrAt10: mean(results.map((r) => reciprocalRank(r.retrieved, r.relevant, CUTOFF))),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
  }
}