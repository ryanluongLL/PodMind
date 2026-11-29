import { describe, it, expect } from "vitest"
import {
  exactMatch,
  firstRelevantRank,
  hitAtK,
  mean,
  neighborMatch,
  parsePassageId,
  percentile,
  recallAtK,
  reciprocalRank,
  sameEpisodeMatch,
  summarize,
} from "./metrics.js"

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

describe("parsePassageId", () => {
  it("splits an id into its episode and index", () => {
    expect(parsePassageId("buzzcast-3f2a91c0b7d4-0012")).toEqual({ episodeId: "buzzcast-3f2a91c0b7d4", index: 12 })
    expect(parsePassageId("nodash")).toBeNull()
    expect(parsePassageId("-0001")).toBeNull()
    expect(parsePassageId("ep-abc")).toBeNull()
  })
})

describe("lenient matching", () => {
  it("counts the passage right before or after as a neighbor, nothing further", () => {
    expect(neighborMatch("ep-0004", "ep-0005")).toBe(true)
    expect(neighborMatch("ep-0006", "ep-0005")).toBe(true)
    expect(neighborMatch("ep-0007", "ep-0005")).toBe(false)
    expect(neighborMatch("other-0005", "ep-0005")).toBe(false)
  })

  it("counts any passage from the same episode for the episode match", () => {
    expect(sameEpisodeMatch("ep-0090", "ep-0005")).toBe(true)
    expect(sameEpisodeMatch("other-0005", "ep-0005")).toBe(false)
  })

  it("falls back to exact ids when an id has another shape", () => {
    expect(neighborMatch("odd", "odd")).toBe(true)
    expect(neighborMatch("odd", "ep-0001")).toBe(false)
    expect(sameEpisodeMatch("odd", "odd")).toBe(true)
    expect(sameEpisodeMatch("ep-0001", "odd")).toBe(false)
  })

  it("hitAtK is 1 when any top k result matches", () => {
    expect(hitAtK(["x-0001", "ep-0006"], ["ep-0005"], 10, neighborMatch)).toBe(1)
    expect(hitAtK(["x-0001", "ep-0006"], ["ep-0005"], 1, neighborMatch)).toBe(0)
    expect(hitAtK(["ep-0006"], ["ep-0005"], 10, exactMatch)).toBe(0)
  })
})

describe("summarize", () => {
  it("counts a neighbor or same episode passage only in the lenient metrics", () => {
    const summary = summarize([
      { queryId: "q1", feed: "f", retrieved: ["ep-0004"], relevant: ["ep-0005"], latenciesMs: [1] },
      { queryId: "q2", feed: "f", retrieved: ["ep-0050"], relevant: ["ep-0005"], latenciesMs: [1] },
    ])
    expect(summary.recallAt10).toBe(0)
    expect(summary.neighborHitAt10).toBe(0.5)
    expect(summary.episodeHitAt10).toBe(1)
  })

  it("finds a passage at rank 50 only in recall@100", () => {
    const retrieved = Array.from({ length: 60 }, (_, i) => `x-${String(i).padStart(4, "0")}`)
    retrieved[49] = "ep-0005"
    const summary = summarize([{ queryId: "q1", feed: "f", retrieved, relevant: ["ep-0005"], latenciesMs: [1] }])
    expect(summary.recallAt10).toBe(0)
    expect(summary.recallAt100).toBe(1)
  })

  it("combines recall, MRR, lenient hits, and latency over every query", () => {
    const summary = summarize([
      { queryId: "q1", feed: "f", retrieved: ["a", "b"], relevant: ["a"], latenciesMs: [1, 2] },
      { queryId: "q2", feed: "f", retrieved: ["x", "b"], relevant: ["b"], latenciesMs: [3, 4] },
      { queryId: "q3", feed: "f", retrieved: ["x"], relevant: ["c"], latenciesMs: [5, 6] },
    ])
    expect(summary.queries).toBe(3)
    expect(summary.recallAt10).toBeCloseTo(2 / 3)
    expect(summary.mrrAt10).toBeCloseTo((1 + 0.5 + 0) / 3)
    expect(summary.neighborHitAt10).toBeCloseTo(2 / 3)
    expect(summary.recallAt100).toBeCloseTo(2 / 3)
    expect(summary.p50Ms).toBe(3)
    expect(summary.p95Ms).toBe(6)
  })
})