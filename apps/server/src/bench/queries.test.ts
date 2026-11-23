import { describe, it, expect } from "vitest"
import type { Passage } from "./corpus.js"
import {
  MIN_SAMPLE_WORDS,
  contentWords,
  overlapWith,
  queryIdFor,
  samplePassages,
  seededRandom,
  shuffle,
  templateFor,
  validateQuerySet,
  type QuerySet,
} from "./queries.js"

function words(count: number, label = "w"): string {
  return Array.from({ length: count }, (_, i) => `${label}${i}`).join(" ")
}

function passage(id: string, feed: string, episodeId: string, text = words(MIN_SAMPLE_WORDS)): Passage {
  return { id, feed, episodeId, start: 0, end: 10, text }
}

/// Two feeds: "big" has 10 episodes with 5 passages each, "small" has 4 episodes with 2 each
function corpus(): Passage[] {
  const all: Passage[] = []
  for (let e = 0; e < 10; e++) {
    for (let p = 0; p < 5; p++) {
      all.push(passage(`big-${e}-${p}`, "big", `big-${e}`))
    }
  }
  for (let e = 0; e < 4; e++) {
    for (let p = 0; p < 2; p++) {
      all.push(passage(`small-${e}-${p}`, "small", `small-${e}`))
    }
  }
  return all
}

describe("seededRandom", () => {
  it("gives the same numbers for the same seed, in the range 0 to 1", () => {
    const a = seededRandom(42)
    const b = seededRandom(42)
    const first = [a(), a(), a()]
    expect([b(), b(), b()]).toEqual(first)
    for (const n of first) {
      expect(n).toBeGreaterThanOrEqual(0)
      expect(n).toBeLessThan(1)
    }
  })

  it("gives different numbers for a different seed", () => {
    expect(seededRandom(1)()).not.toBe(seededRandom(2)())
  })
})

describe("shuffle", () => {
  it("keeps every item, does not change the input, and repeats with the same seed", () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8]
    const once = shuffle(items, seededRandom(7))
    expect([...once].sort((x, y) => x - y)).toEqual(items)
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(shuffle(items, seededRandom(7))).toEqual(once)
  })
})

describe("samplePassages", () => {
  it("takes the same number from every feed, at most one per episode", () => {
    const sample = samplePassages(corpus(), 3, 99)
    expect(sample.filter((p) => p.feed === "big")).toHaveLength(3)
    expect(sample.filter((p) => p.feed === "small")).toHaveLength(3)
    const episodes = sample.map((p) => p.episodeId)
    expect(new Set(episodes).size).toBe(episodes.length)
  })

  it("is repeatable with the same seed and changes with another", () => {
    const ids = (seed: number) => samplePassages(corpus(), 3, seed).map((p) => p.id)
    expect(ids(5)).toEqual(ids(5))
    expect(ids(5)).not.toEqual(ids(6))
  })

  it("takes what it can when a feed has fewer episodes than asked", () => {
    const sample = samplePassages(corpus(), 8, 1)
    expect(sample.filter((p) => p.feed === "big")).toHaveLength(8)
    expect(sample.filter((p) => p.feed === "small")).toHaveLength(4)
  })

  it("skips passages too short to search for", () => {
    const short = passage("short", "only", "ep-1", words(MIN_SAMPLE_WORDS - 1))
    const long = passage("long", "only", "ep-2")
    expect(samplePassages([short, long], 5, 3).map((p) => p.id)).toEqual(["long"])
  })
})

describe("templateFor", () => {
  it("creates numbered, empty queries with the source passage as relevant", () => {
    const sample = [passage("p1", "big", "e1"), passage("p2", "small", "e2")]
    expect(templateFor(sample, 11, 1)).toEqual({
      seed: 11,
      perFeed: 1,
      queries: [
        { id: "q001", feed: "big", sourcePassageId: "p1", query: "", relevant: ["p1"] },
        { id: "q002", feed: "small", sourcePassageId: "p2", query: "", relevant: ["p2"] },
      ],
    })
    expect(queryIdFor(119)).toBe("q120")
  })
})

describe("overlapWith", () => {
  it("measures the share of the query's content words found in the passage", () => {
    expect(contentWords("Why are the Listeners leaving?")).toEqual(["listeners", "leaving"])
    /// "why" is a stopword, so 2 of the 3 words (listeners, spotify) are shared
    expect(overlapWith("why listeners leave spotify", "the listeners are leaving spotify")).toBeCloseTo(2 / 3)
  })

  it("is 1 for a copied phrase, 0 for different words, and 0 for only stopwords", () => {
    expect(overlapWith("podcast advertising revenue", "podcast advertising revenue grew")).toBe(1)
    expect(overlapWith("money from ads", "podcast advertising revenue")).toBe(0)
    expect(overlapWith("what is the", "anything")).toBe(0)
  })
})

describe("validateQuerySet", () => {
  const passages = new Map<string, Passage>([
    ["p1", passage("p1", "big", "e1", "podcast advertising revenue grew a lot this year")],
    ["p2", passage("p2", "big", "e2", "a new app lets listeners leave voice comments")],
  ])

  function setOf(queries: Partial<QuerySet["queries"][number]>[]): QuerySet {
    return {
      seed: 1,
      perFeed: 2,
      queries: queries.map((q, i) => ({
        id: `q00${i + 1}`,
        feed: "big",
        sourcePassageId: "p1",
        query: "how do shows make money",
        relevant: ["p1"],
        ...q,
      })),
    }
  }

  it("accepts a clean set", () => {
    const set = setOf([{}, { sourcePassageId: "p2", relevant: ["p2"], query: "can fans send audio replies" }])
    expect(validateQuerySet(set, passages)).toEqual([])
  })

  it("reports empty, duplicate, and unknown entries as errors", () => {
    const set = setOf([
      { query: "  " },
      { id: "q001", query: "How do shows make money" },
      { query: "how do shows make money" },
      { relevant: ["p1", "nope"] },
      { relevant: ["p2"] },
    ])
    const messages = validateQuerySet(set, passages).map((p) => `${p.kind} ${p.id}: ${p.message}`)
    expect(messages).toEqual([
      "error q001: query is empty",
      "error q001: duplicate query id",
      "error q003: same text as q001",
      "error q004: same text as q001",
      "error q004: unknown passage nope",
      "error q005: same text as q001",
      "error q005: relevant list is missing the source passage",
    ])
  })

  it("warns when a query copies its passage", () => {
    const problems = validateQuerySet(setOf([{ query: "podcast advertising revenue grew" }]), passages)
    expect(problems).toEqual([
      { id: "q001", kind: "warning", message: "100% of its words are in the passage. Try your own words." },
    ])
  })
})