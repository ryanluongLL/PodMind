import type { QuerySet } from "./queries.js"

/// Pure helpers for pooled relevance judgments, the method TREC uses when
/// nobody can read the whole corpus for every query. Each engine's top few
/// results are pooled, a judge reads every pooled passage once, and every
/// passage judged relevant joins the query's answer key. Each engine is then
/// scored against the same, fuller key, so an engine that finds a good answer
/// nobody labeled is no longer marked wrong.
///
/// Known limit: a passage that no pooled engine ranked in its top POOL_DEPTH
/// is never judged and still counts as not relevant. That is the standard
/// trade-off of pooling, and the reason the pool takes from several engines.

/// How many results to take from each engine
export const POOL_DEPTH = 5

/// Queries per batch sheet, small enough to paste into one chat message
export const BATCH_SIZE = 10

/// Query id to the passage ids that need a judgment
export type Pools = Record<string, string[]>

/// Query id to the passage ids judged relevant
export type Judgments = Record<string, string[]>

/// Merges several engines' rankings into one list without repeats, taking
/// rank 1 from every engine, then rank 2, and so on. Passages already in the
/// answer key are skipped, since they need no judgment.
export function poolFor(rankings: string[][], alreadyRelevant: string[], depth = POOL_DEPTH): string[] {
  const known = new Set(alreadyRelevant)
  const pooled: string[] = []
  const seen = new Set<string>()
  for (let rank = 0; rank < depth; rank++) {
    for (const ranking of rankings) {
      const id = ranking[rank]
      if (id === undefined || known.has(id) || seen.has(id)) {
        continue
      }
      seen.add(id)
      pooled.push(id)
    }
  }
  return pooled
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

export interface JudgmentProblem {
  queryId: string
  message: string
}

export interface ApplyResult {
  set: QuerySet
  added: number
  problems: JudgmentProblem[]
}

/// Adds judged passages to each query's relevant list. Only passages that were
/// in that query's pool are accepted, which catches an id copied into the
/// wrong query or mistyped. The original source passage is never removed, and
/// nothing is added twice, so applying the same judgments again changes nothing.
export function applyJudgments(set: QuerySet, pools: Pools, judgments: Judgments): ApplyResult {
  const problems: JudgmentProblem[] = []
  const byId = new Map(set.queries.map((q) => [q.id, q]))

  for (const [queryId, ids] of Object.entries(judgments)) {
    if (!byId.has(queryId)) {
      problems.push({ queryId, message: "no query with this id" })
      continue
    }
    if (!Array.isArray(ids)) {
      problems.push({ queryId, message: "judgment must be a list of passage ids" })
      continue
    }
    const pool = new Set(pools[queryId] ?? [])
    for (const id of ids) {
      if (!pool.has(id)) {
        problems.push({ queryId, message: `${id} was not in this query's pool` })
      }
    }
  }
  if (problems.length > 0) {
    return { set, added: 0, problems }
  }

  let added = 0
  const queries = set.queries.map((q) => {
    const judged = judgments[q.id] ?? []
    const relevant = [...q.relevant]
    for (const id of judged) {
      if (!relevant.includes(id)) {
        relevant.push(id)
        added += 1
      }
    }
    return { ...q, relevant }
  })
  return { set: { ...set, queries }, added, problems }
}