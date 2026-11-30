import { describe, it, expect } from "vitest"
import { SemanticEngine, cacheKeyFor, normalize, type Embedder, type VectorCache } from "./semantic.js"

/// A stand-in for the real model: words in the same group get the same
/// direction, so "geocaching" and "treasure" count as close in meaning even
/// though they share no letters. Counts every call, to check caching.
function fakeEmbedder(): Embedder & { calls: number; textsEmbedded: number } {
  const groups: Record<string, number> = {
    geocaching: 0, treasure: 0, outdoors: 0,
    money: 1, revenue: 1, ads: 1,
    video: 2, youtube: 2, tv: 2,
  }
  const embedder = {
    model: "fake-model",
    dimensions: 3,
    calls: 0,
    textsEmbedded: 0,
    async embed(texts: string[]): Promise<Float32Array[]> {
      embedder.calls += 1
      embedder.textsEmbedded += texts.length
      return texts.map((text) => {
        const vector = new Float32Array(3)
        for (const word of text.toLowerCase().split(/\s+/)) {
          const group = groups[word]
          if (group !== undefined) {
            vector[group] = (vector[group] as number) + 1
          }
        }
        return vector
      })
    },
  }
  return embedder
}

function memoryCache(): VectorCache & { saved: Map<string, Float32Array> } {
  const saved = new Map<string, Float32Array>()
  return {
    saved,
    async load(key, floats) {
      const hit = saved.get(key)
      if (hit === undefined || hit.length !== floats) {
        return null
      }
      return hit
    },
    async save(key, vectors) {
      saved.set(key, vectors)
    },
  }
}

const DOCS = [
  { id: "geo", text: "we went geocaching outdoors" },
  { id: "ads", text: "ads revenue grew" },
  { id: "vid", text: "youtube video on tv" },
]

describe("normalize", () => {
  it("scales a vector to length 1 and leaves a zero vector alone", () => {
    /// 32 bit floats can not hold 0.6 exactly, so compare closely, not exactly
    const unit = normalize(new Float32Array([3, 4]))
    expect(unit[0]).toBeCloseTo(0.6, 6)
    expect(unit[1]).toBeCloseTo(0.8, 6)
    expect(Array.from(normalize(new Float32Array([0, 0])))).toEqual([0, 0])
  })
})

describe("cacheKeyFor", () => {
  it("changes when the model, an id, or any text changes", () => {
    const key = cacheKeyFor("m", DOCS)
    expect(cacheKeyFor("m", DOCS)).toBe(key)
    expect(cacheKeyFor("other", DOCS)).not.toBe(key)
    expect(cacheKeyFor("m", [{ ...DOCS[0]!, text: "changed" }, ...DOCS.slice(1)])).not.toBe(key)
    expect(cacheKeyFor("m", [{ ...DOCS[0]!, id: "x" }, ...DOCS.slice(1)])).not.toBe(key)
  })
})

describe("SemanticEngine", () => {
  it("finds a passage by meaning with no word in common", async () => {
    const engine = new SemanticEngine("semantic", fakeEmbedder())
    await engine.build(DOCS)
    const hits = await engine.search("treasure", 3)
    expect(hits[0]?.id).toBe("geo")
    expect(hits[0]?.score).toBeCloseTo(1)
  })

  it("ranks every passage, best first, and respects k", async () => {
    const engine = new SemanticEngine("semantic", fakeEmbedder())
    await engine.build(DOCS)
    const hits = await engine.search("money tv", 2)
    expect(hits).toHaveLength(2)
    expect(hits[0]!.score).toBeGreaterThanOrEqual(hits[1]!.score)
  })

  it("embeds in batches and reports progress", async () => {
    const embedder = fakeEmbedder()
    const progress: number[] = []
    const engine = new SemanticEngine("semantic", embedder, {
      batchSize: 2,
      onProgress: (done) => progress.push(done),
    })
    await engine.build(DOCS)
    expect(embedder.calls).toBe(2)
    expect(progress).toEqual([2, 3])
  })

  it("reuses cached vectors instead of embedding again", async () => {
    const cache = memoryCache()
    const first = fakeEmbedder()
    await new SemanticEngine("semantic", first, { cache }).build(DOCS)
    expect(first.textsEmbedded).toBe(3)
    expect(cache.saved.size).toBe(1)

    const second = fakeEmbedder()
    const engine = new SemanticEngine("semantic", second, { cache })
    await engine.build(DOCS)
    expect(second.textsEmbedded).toBe(0)
    expect((await engine.search("youtube", 1))[0]?.id).toBe("vid")
  })

  it("rejects vectors of the wrong size from the model", async () => {
    const broken: Embedder = {
      model: "broken",
      dimensions: 3,
      async embed(texts) {
        return texts.map(() => new Float32Array(2))
      },
    }
    await expect(new SemanticEngine("s", broken).build(DOCS)).rejects.toThrow("Expected 3 numbers")
  })

  it("returns nothing when the index is empty", async () => {
    const engine = new SemanticEngine("semantic", fakeEmbedder())
    await engine.build([])
    expect(await engine.search("video", 5)).toEqual([])
  })
})