import { describe, it, expect } from "vitest"
import { Bm25Engine, Bm25Index } from "./bm25.js"

const NO_STEM = { tokenize: { stem: false } }

function index(texts: string[], options = NO_STEM): Bm25Index {
  const idx = new Bm25Index(options)
  idx.build(texts.map((text, i) => ({ id: `d${i}`, text })))
  return idx
}

describe("Bm25Index", () => {
  it("scores a match exactly as the BM25 formula says", () => {
    const idx = index(["cat sat", "dog sat", "cat cat dog"])
    const k1 = 1.2
    const b = 0.75
    const avg = 7 / 3
    const idf = Math.log(1 + (3 - 2 + 0.5) / (2 + 0.5))
    const score = (tf: number, len: number) => (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / avg))

    const hits = idx.search("cat", 10)
    expect(hits.map((h) => h.id)).toEqual(["d2", "d0"])
    expect(hits[0]?.score).toBeCloseTo(score(2, 3), 10)
    expect(hits[1]?.score).toBeCloseTo(score(1, 2), 10)
  })

  it("ranks a rare word above a common one", () => {
    const idx = index(["podcast geocaching", "podcast news", "podcast ads", "podcast video"])
    const hits = idx.search("podcast geocaching", 10)
    expect(hits[0]?.id).toBe("d0")
    expect(idx.idf("geocaching")).toBeGreaterThan(idx.idf("podcast"))
  })

  it("prefers the shorter passage when both mention the term once", () => {
    const idx = index(["editing tips", "editing tips plus lots of other unrelated words here today"])
    expect(idx.search("editing", 2).map((h) => h.id)).toEqual(["d0", "d1"])
  })

  it("never scores below zero, even for a term in every document", () => {
    const idx = index(["podcast one", "podcast two", "podcast three"])
    for (const hit of idx.search("podcast", 3)) {
      expect(hit.score).toBeGreaterThan(0)
    }
  })

  it("returns nothing for unknown words or only stopwords", () => {
    const idx = index(["cat sat"])
    expect(idx.search("zebra", 5)).toEqual([])
    expect(idx.search("the of and", 5)).toEqual([])
  })

  it("counts a word typed twice in the query once", () => {
    const idx = index(["cat sat", "dog sat"])
    expect(idx.search("cat cat", 5)).toEqual(idx.search("cat", 5))
  })

  it("gives the same answer to the same query every time", () => {
    const idx = index(["cat sat", "dog sat", "cat cat dog"])
    const first = idx.search("cat dog", 5)
    idx.search("sat", 5)
    expect(idx.search("cat dog", 5)).toEqual(first)
  })

  it("matches different forms of a word when stemming is on", () => {
    const idx = index(["we edited the episode", "we recorded the episode"], { tokenize: { stem: true } })
    expect(idx.search("editing", 5).map((h) => h.id)).toEqual(["d0"])
  })

  it("reports the size of the index", () => {
    expect(index(["cat sat", "dog sat"]).stats()).toEqual({
      documents: 2,
      terms: 3,
      postings: 4,
      avgDocLength: 2,
    })
    expect(index([]).stats().avgDocLength).toBe(0)
  })
})

describe("Bm25Engine", () => {
  it("builds and searches through the shared engine shape", async () => {
    const engine = new Bm25Engine("bm25")
    await engine.build([
      { id: "a", text: "smart speakers" },
      { id: "b", text: "video podcasts" },
    ])
    expect(engine.name).toBe("bm25")
    expect((await engine.search("speaker", 5)).map((h) => h.id)).toEqual(["a"])
  })
})