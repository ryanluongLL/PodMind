import type { SearchDocument, SearchEngine, SearchHit } from "./types.js"

/// Hybrid search with Reciprocal Rank Fusion (Cormack, Clarke and Buettcher,
/// SIGIR 2009). Keyword search is good at exact names ("Acast", "geocaching")
/// and semantic search is good at meaning. RRF combines their rankings:
///
///   score(passage) = sum over engines of 1 / (K + rank in that engine)
///
/// It uses ranks only, never raw scores, so it does not matter that BM25
/// scores run from 0 to 30 while cosine similarity runs from -1 to 1. K = 60
/// is the value from the paper: it keeps one engine's first place from
/// outweighing strong agreement lower down.

export const RRF_K = 60

/// How deep each engine's list goes before fusing. A passage at rank 40 in
/// both lists can still win, which is the point of fusion.
export const FUSION_DEPTH = 50

export function reciprocalRankFusion(rankings: SearchHit[][], k = RRF_K): SearchHit[] {
  const fused = new Map<string, number>()
  for (const ranking of rankings) {
    ranking.forEach((hit, index) => {
      fused.set(hit.id, (fused.get(hit.id) ?? 0) + 1 / (k + index + 1))
    })
  }
  return [...fused.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score
      }
      if (a.id < b.id) {
        return -1
      }
      if (a.id > b.id) {
        return 1
      }
      return 0
    })
}

export class HybridEngine implements SearchEngine {
  readonly name: string
  private readonly engines: SearchEngine[]
  private readonly depth: number

  constructor(name: string, engines: SearchEngine[], depth = FUSION_DEPTH) {
    this.name = name
    this.engines = engines
    this.depth = depth
  }

  async build(documents: SearchDocument[]): Promise<void> {
    for (const engine of this.engines) {
      await engine.build(documents)
    }
  }

  async search(query: string, k: number): Promise<SearchHit[]> {
    const rankings = await Promise.all(this.engines.map((engine) => engine.search(query, this.depth)))
    return reciprocalRankFusion(rankings).slice(0, k)
  }
}