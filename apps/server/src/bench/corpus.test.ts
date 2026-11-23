import { describe, it, expect } from "vitest"
import {
  countWords,
  episodeIdFor,
  pickEpisodeKeys,
  textHashFor,
  toPassages,
  type CorpusManifest,
} from "./corpus.js"
import type { Segment } from "../transcripts/feedTranscript.js"

/// A segment with "words" words, starting at "start" and lasting "seconds"
function seg(start: number, words: number, seconds = 5, label = "w"): Segment {
  const text = Array.from({ length: words }, (_, i) => `${label}${i}`).join(" ")
  return { start, end: start + seconds, text }
}

function manifestWith(episodes: { feed: string; episodeKey: string }[]): CorpusManifest {
  return {
    builtAt: "2026-11-19T00:00:00.000Z",
    passageTargetWords: 80,
    passageMaxSeconds: 60,
    feeds: [],
    episodes: episodes.map((e, i) => ({
      id: `id-${i}`,
      feed: e.feed,
      episodeKey: e.episodeKey,
      title: "t",
      publishedAt: null,
      passages: 1,
      words: 1,
      textHash: "h",
    })),
  }
}

describe("countWords", () => {
  it("counts words split by any whitespace", () => {
    expect(countWords("hello   big\nworld")).toBe(3)
    expect(countWords("  ")).toBe(0)
    expect(countWords("")).toBe(0)
  })
})

describe("episodeIdFor", () => {
  it("is short, stable, readable, and different per episode", () => {
    const a = episodeIdFor("podnews", "https://podnews.net/audio/ep1.mp3")
    expect(a).toMatch(/^podnews-[0-9a-f]{12}$/)
    expect(episodeIdFor("podnews", "https://podnews.net/audio/ep1.mp3")).toBe(a)
    expect(episodeIdFor("podnews", "https://podnews.net/audio/ep2.mp3")).not.toBe(a)
  })
})

describe("toPassages", () => {
  it("closes a passage once it reaches the target word count", () => {
    const passages = toPassages("f", "ep", [seg(0, 50), seg(5, 40), seg(10, 30), seg(15, 60)], 80, 60)
    expect(passages.map((p) => countWords(p.text))).toEqual([90, 90])
    expect(passages[0]).toMatchObject({ start: 0, end: 10, feed: "f", episodeId: "ep" })
    expect(passages[1]).toMatchObject({ start: 10, end: 20 })
  })

  it("gives passages ids in order with zero padding", () => {
    const passages = toPassages("f", "ep", [seg(0, 80), seg(5, 80), seg(10, 80)], 80, 60)
    expect(passages.map((p) => p.id)).toEqual(["ep-0000", "ep-0001", "ep-0002"])
  })

  it("starts a new passage before one would run past the time limit", () => {
    const passages = toPassages("f", "ep", [seg(0, 10, 20), seg(20, 10, 20), seg(40, 30, 30)], 80, 60)
    expect(passages.map((p) => [p.start, p.end])).toEqual([
      [0, 40],
      [40, 70],
    ])
  })

  it("folds a short leftover into the last passage", () => {
    const passages = toPassages("f", "ep", [seg(0, 80), seg(5, 10)], 80, 60)
    expect(passages).toHaveLength(1)
    expect(countWords(passages[0]?.text ?? "")).toBe(90)
    expect(passages[0]?.end).toBe(10)
  })

  it("keeps a leftover of a quarter of the target or more as its own passage", () => {
    const passages = toPassages("f", "ep", [seg(0, 80), seg(5, 20)], 80, 60)
    expect(passages.map((p) => countWords(p.text))).toEqual([80, 20])
  })

  it("keeps a short transcript as one passage", () => {
    const passages = toPassages("f", "ep", [seg(0, 5)], 80, 60)
    expect(passages).toHaveLength(1)
  })

  it("skips empty segments and returns nothing for an empty transcript", () => {
    expect(toPassages("f", "ep", [], 80, 60)).toEqual([])
    expect(toPassages("f", "ep", [{ start: 0, end: 1, text: "  " }], 80, 60)).toEqual([])
  })

  it("keeps every word in order with nothing lost or repeated", () => {
    const segments = [seg(0, 33, 4, "a"), seg(4, 51, 9, "b"), seg(13, 7, 2, "c"), seg(15, 95, 30, "d")]
    const joined = toPassages("f", "ep", segments).map((p) => p.text).join(" ")
    expect(joined).toBe(segments.map((s) => s.text).join(" "))
  })
})

describe("textHashFor", () => {
  it("changes when any passage text changes, and only then", () => {
    const passages = toPassages("f", "ep", [seg(0, 80), seg(5, 80)], 80, 60)
    const same = toPassages("f", "ep", [seg(0, 80), seg(5, 80)], 80, 60)
    expect(textHashFor(passages)).toBe(textHashFor(same))

    const edited = passages.map((p, i) => (i === 1 ? { ...p, text: `${p.text} extra` } : p))
    expect(textHashFor(edited)).not.toBe(textHashFor(passages))
  })
})

describe("pickEpisodeKeys", () => {
  const live = ["new-3", "ep-2", "ep-1"]

  it("takes every live episode on the first build", () => {
    expect(pickEpisodeKeys("f", live, null, false, null)).toEqual({ keys: live, missing: [] })
  })

  it("applies the limit on a new pick, newest first as the feed lists them", () => {
    expect(pickEpisodeKeys("f", live, null, false, 2).keys).toEqual(["new-3", "ep-2"])
  })

  it("keeps the pinned episodes once a manifest exists, ignoring new ones", () => {
    const manifest = manifestWith([
      { feed: "f", episodeKey: "ep-1" },
      { feed: "f", episodeKey: "ep-2" },
      { feed: "other", episodeKey: "x" },
    ])
    expect(pickEpisodeKeys("f", live, manifest, false, null)).toEqual({
      keys: ["ep-1", "ep-2"],
      missing: [],
    })
  })

  it("reports pinned episodes that disappeared from the feed", () => {
    const manifest = manifestWith([
      { feed: "f", episodeKey: "ep-1" },
      { feed: "f", episodeKey: "gone" },
    ])
    expect(pickEpisodeKeys("f", live, manifest, false, null)).toEqual({
      keys: ["ep-1"],
      missing: ["gone"],
    })
  })

  it("ignores the manifest when refreshing", () => {
    const manifest = manifestWith([{ feed: "f", episodeKey: "ep-1" }])
    expect(pickEpisodeKeys("f", live, manifest, true, null).keys).toEqual(live)
  })
})