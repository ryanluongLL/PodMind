import { describe, it, expect } from "vitest"
import { HybridEngine, RRF_K, reciprocalRankFusion } from "./hybrid.js"
import type { SearchDocument, SearchEngine, SearchHit } from "./types.js"

function hits(...ids: string[]): SearchHit[] {
  return ids.map((id, i) => ({ id, score: 100 - i }))
}

/// An engine that always returns the same ranking, and records what it was asked
function fixed(name: string, ranking: SearchHit[]): SearchEngine & { built: number; asked: number[] } {
  return {
    name,
    built: 0,
    asked: [],
    async build(_documents: SearchDocument[]) {
      this.built += 1
    },
    async search(_query: string, k: number) {
      this.asked.push(k)
      return ranking.slice(0, k)
    },
  }
}

describe("reciprocalRankFusion", () => {
  it("adds 1 / (K + rank) from every list", () => {
    const fused = reciprocalRankFusion([hits("a", "b"), hits("b", "c")])
    expect(fused.map((h) => h.id)).toEqual(["b", "a", "c"])
    expect(fused[0]?.score).toBeCloseTo(1 / (RRF_K + 2) + 1 / (RRF_K + 1))
    expect(fused[1]?.score).toBeCloseTo(1 / (RRF_K + 1))
  })

  it("lets agreement lower down beat a single first place", () => {
    const fused = reciprocalRankFusion([hits("top-in-one", "both"), hits("x", "y", "both")])
    expect(fused[0]?.id).toBe("both")
  })

  it("ignores raw scores, so engines on different scales mix fairly", () => {
    const bm25 = [{ id: "a", score: 31.2 }, { id: "b", score: 0.4 }]
    const cosine = [{ id: "b", score: 0.91 }, { id: "a", score: 0.9 }]
    const fused = reciprocalRankFusion([bm25, cosine])
    expect(fused[0]?.score).toBeCloseTo(fused[1]!.score)
  })

  it("breaks ties by id so the order never changes between runs", () => {
    expect(reciprocalRankFusion([hits("b"), hits("a")]).map((h) => h.id)).toEqual(["a", "b"])
    expect(reciprocalRankFusion([])).toEqual([])
  })
})

describe("HybridEngine", () => {
  it("builds every engine, searches each deeper than k, and fuses", async () => {
    const keyword = fixed("bm25", hits("a", "b", "c"))
    const semantic = fixed("semantic", hits("c", "a", "d"))
    const engine = new HybridEngine("hybrid", [keyword, semantic], 3)
    await engine.build([])
    expect(keyword.built).toBe(1)
    expect(semantic.built).toBe(1)

    const result = await engine.search("anything", 2)
    expect(result.map((h) => h.id)).toEqual(["a", "c"])
    expect(keyword.asked).toEqual([3])
    expect(semantic.asked).toEqual([3])
  })
})