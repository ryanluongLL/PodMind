import { describe, it, expect } from "vitest"
import { applyJudgments, chunk, poolFor } from "./pooling.js"
import type { QuerySet } from "./queries.js"

function set(): QuerySet {
  return {
    seed: 1,
    perFeed: 1,
    queries: [
      { id: "q001", feed: "f", sourcePassageId: "s1", query: "a", relevant: ["s1"] },
      { id: "q002", feed: "f", sourcePassageId: "s2", query: "b", relevant: ["s2"] },
    ],
  }
}

describe("poolFor", () => {
  it("takes rank 1 from every engine, then rank 2, without repeats", () => {
    const pool = poolFor([["a", "b", "c"], ["b", "d"], ["e", "a"]], [], 2)
    expect(pool).toEqual(["a", "b", "e", "d"])
  })

  it("skips passages already known to be relevant", () => {
    expect(poolFor([["s1", "x"], ["y", "s1"]], ["s1"], 5)).toEqual(["y", "x"])
  })

  it("stops at the given depth and handles short rankings", () => {
    expect(poolFor([["a", "b", "c", "d"]], [], 2)).toEqual(["a", "b"])
    expect(poolFor([[], ["z"]], [], 5)).toEqual(["z"])
  })
})

describe("chunk", () => {
  it("splits into groups of the given size, the last one shorter", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })
})

describe("applyJudgments", () => {
  const pools = { q001: ["x", "y"], q002: ["z"] }

  it("adds judged passages and keeps the source passage first", () => {
    const result = applyJudgments(set(), pools, { q001: ["y", "x"], q002: [] })
    expect(result.problems).toEqual([])
    expect(result.added).toBe(2)
    expect(result.set.queries[0]?.relevant).toEqual(["s1", "y", "x"])
    expect(result.set.queries[1]?.relevant).toEqual(["s2"])
  })

  it("changes nothing when the same judgments are applied twice", () => {
    const once = applyJudgments(set(), pools, { q001: ["x"] }).set
    const twice = applyJudgments(once, pools, { q001: ["x"] })
    expect(twice.added).toBe(0)
    expect(twice.set.queries[0]?.relevant).toEqual(["s1", "x"])
  })

  it("rejects ids outside the pool and unknown queries, and applies nothing", () => {
    const original = set()
    const result = applyJudgments(original, pools, { q001: ["x", "z"], q999: ["x"] })
    expect(result.problems).toEqual([
      { queryId: "q001", message: "z was not in this query's pool" },
      { queryId: "q999", message: "no query with this id" },
    ])
    expect(result.added).toBe(0)
    expect(result.set).toBe(original)
  })

  it("rejects a judgment that is not a list", () => {
    const result = applyJudgments(set(), pools, { q001: "x" as unknown as string[] })
    expect(result.problems).toEqual([{ queryId: "q001", message: "judgment must be a list of passage ids" }])
  })
})