import { describe, it, expect } from "vitest"
import { firstRelevantRank, mean, percentile, recallAtK, reciprocalRank, summarize } from "./metrics.js"

describe("recallAtK", () => {
  it("is the share of relevant passages found in the top k", () => {
    expect(recallAtK(["a", "b", "c"], ["b"], 10)).toBe(1)
    expect(recallAtK(["a", "b", "c"], ["c", "z"], 10)).toBe(0.5)
    expect(recallAtK(["a", "b", "c"], ["c"], 2)).toBe(0)
    expect(recallAtK(["a"], [], 10)).toBe(0)
  })
})

describe("reciprocalRank", () => {
  it("is 1 over the rank of the first relevant result, or 0", () => {
    expect(reciprocalRank(["x", "a"], ["a"], 10)).toBe(0.5)
    expect(reciprocalRank(["a", "b"], ["b", "a"], 10)).toBe(1)
    expect(reciprocalRank(["x", "y", "a"], ["a"], 2)).toBe(0)
    expect(firstRelevantRank(["x", "y", "a"], ["a"], 10)).toBe(3)
    expect(firstRelevantRank([], ["a"], 10)).toBeNull()
  })
})

describe("mean and percentile", () => {
  it("average and nearest rank percentiles", () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5)
    expect(mean([])).toBe(0)
    const values = Array.from({ length: 100 }, (_, i) => 100 - i)
    expect(percentile(values, 50)).toBe(50)
    expect(percentile(values, 95)).toBe(95)
    expect(percentile(values, 100)).toBe(100)
    expect(percentile([7], 95)).toBe(7)
    expect(percentile([], 50)).toBe(0)
  })
})

describe("summarize", () => {
  it("combines recall, MRR, and latency over every query", () => {
    const summary = summarize([
      { queryId: "q1", feed: "f", retrieved: ["a", "b"], relevant: ["a"], latenciesMs: [1, 2] },
      { queryId: "q2", feed: "f", retrieved: ["x", "b"], relevant: ["b"], latenciesMs: [3, 4] },
      { queryId: "q3", feed: "f", retrieved: ["x"], relevant: ["c"], latenciesMs: [5, 6] },
    ])
    expect(summary.queries).toBe(3)
    expect(summary.recallAt10).toBeCloseTo(2 / 3)
    expect(summary.mrrAt10).toBeCloseTo((1 + 0.5 + 0) / 3)
    expect(summary.p50Ms).toBe(3)
    expect(summary.p95Ms).toBe(6)
  })
})