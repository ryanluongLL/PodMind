import { describe, it, expect } from "vitest"
import { topK } from "./topK.js"

/// The slow, obviously correct answer: sort everything, take k
function reference(docs: number[], scores: number[], k: number): number[] {
  return [...docs]
    .sort((a, b) => {
      const diff = (scores[b] as number) - (scores[a] as number)
      if (diff !== 0) {
        return diff
      }
      return a - b
    })
    .slice(0, k)
}

describe("topK", () => {
  it("returns the k best, best first", () => {
    const scores = [0.5, 3, 1, 2.5, 0.1]
    expect(topK([0, 1, 2, 3, 4], scores, 3)).toEqual([
      { doc: 1, score: 3 },
      { doc: 3, score: 2.5 },
      { doc: 2, score: 1 },
    ])
  })

  it("breaks ties on the lower document number, whatever the input order", () => {
    const scores = [1, 1, 1, 1]
    expect(topK([3, 1, 2, 0], scores, 2).map((r) => r.doc)).toEqual([0, 1])
  })

  it("handles k of zero, k larger than the input, and no input", () => {
    expect(topK([0, 1], [1, 2], 0)).toEqual([])
    expect(topK([0, 1], [1, 2], 10).map((r) => r.doc)).toEqual([1, 0])
    expect(topK([], [], 5)).toEqual([])
  })

  it("agrees with a full sort on many random inputs", () => {
    let seed = 7
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    for (let round = 0; round < 200; round++) {
      const n = Math.floor(random() * 60)
      /// Few distinct values, so ties are common
      const scores = Array.from({ length: n }, () => Math.floor(random() * 8))
      const docs = Array.from({ length: n }, (_, i) => i).sort(() => random() - 0.5)
      const k = Math.floor(random() * 15)
      expect(topK(docs, scores, k).map((r) => r.doc)).toEqual(reference(docs, scores, k))
    }
  })
})