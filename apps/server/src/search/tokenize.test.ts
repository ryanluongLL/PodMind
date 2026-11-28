import { describe, it, expect } from "vitest"
import { tokenize } from "./tokenize.js"

describe("tokenize", () => {
  it("lowercases, drops stopwords and filler words, and stems", () => {
    expect(tokenize("The Hosts were EDITING um their episodes")).toEqual(["host", "edit", "episod"])
  })

  it("keeps the words as they are when stemming is off", () => {
    expect(tokenize("The Hosts were EDITING", { stem: false })).toEqual(["hosts", "editing"])
  })

  it("drops possessives and joins contractions instead of splitting them", () => {
    expect(tokenize("the guest's mic", { stem: false })).toEqual(["guest", "mic"])
    expect(tokenize("don\u2019t stop", { stem: false })).toEqual(["dont", "stop"])
  })

  it("keeps numbers and splits on punctuation", () => {
    expect(tokenize("$9.2bn in 2026!", { stem: false })).toEqual(["9", "2bn", "2026"])
  })

  it("returns nothing for empty text or only stopwords", () => {
    expect(tokenize("")).toEqual([])
    expect(tokenize("what is the")).toEqual([])
  })
})