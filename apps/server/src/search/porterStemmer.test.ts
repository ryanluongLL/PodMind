import { describe, it, expect } from "vitest"
import { measure, stem } from "./porterStemmer.js"

/// Every example word from Porter's 1980 paper, "An algorithm for suffix
/// stripping", with the stem the paper gives. If one of these breaks, the
/// stemmer no longer matches the published algorithm.
const PAPER_EXAMPLES: Record<string, string> = {
  caresses: "caress", ponies: "poni", ties: "ti", caress: "caress", cats: "cat",
  feed: "feed", agreed: "agre", plastered: "plaster", bled: "bled", motoring: "motor",
  sing: "sing", conflated: "conflat", troubled: "troubl", sized: "size", hopping: "hop",
  tanned: "tan", falling: "fall", hissing: "hiss", fizzed: "fizz", failing: "fail",
  filing: "file", happy: "happi", sky: "sky", relational: "relat", conditional: "condit",
  rational: "ration", valenci: "valenc", hesitanci: "hesit", digitizer: "digit",
  conformabli: "conform", radicalli: "radic", differentli: "differ", vileli: "vile",
  analogousli: "analog", vietnamization: "vietnam", predication: "predic", operator: "oper",
  feudalism: "feudal", decisiveness: "decis", hopefulness: "hope", callousness: "callous",
  formaliti: "formal", sensitiviti: "sensit", sensibiliti: "sensibl", triplicate: "triplic",
  formative: "form", formalize: "formal", electriciti: "electr", electrical: "electr",
  hopeful: "hope", goodness: "good", revival: "reviv", allowance: "allow", inference: "infer",
  airliner: "airlin", gyroscopic: "gyroscop", adjustable: "adjust", defensible: "defens",
  irritant: "irrit", replacement: "replac", adjustment: "adjust", dependent: "depend",
  adoption: "adopt", homologou: "homolog", communism: "commun", activate: "activ",
  angulariti: "angular", homologous: "homolog", effective: "effect", bowdlerize: "bowdler",
  probate: "probat", rate: "rate", cease: "ceas", controll: "control", roll: "roll",
  generalizations: "gener", oscillators: "oscil",
}

describe("stem", () => {
  it("matches every example in Porter's paper", () => {
    const wrong: string[] = []
    for (const [word, expected] of Object.entries(PAPER_EXAMPLES)) {
      const actual = stem(word)
      if (actual !== expected) {
        wrong.push(`${word}: got ${actual}, expected ${expected}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it("gives related forms the same stem", () => {
    const forms = ["connect", "connected", "connecting", "connection", "connections"]
    expect(new Set(forms.map(stem))).toEqual(new Set(["connect"]))
    expect(stem("editing")).toBe(stem("edited"))
  })

  it("leaves one and two letter words alone", () => {
    expect(stem("is")).toBe("is")
    expect(stem("a")).toBe("a")
  })

  it("keeps the ion of words like onion, where it is not a suffix", () => {
    expect(stem("onion")).toBe("onion")
  })
})

describe("measure", () => {
  it("counts vowel then consonant groups as in the paper", () => {
    expect(measure("tr")).toBe(0)
    expect(measure("ee")).toBe(0)
    expect(measure("tree")).toBe(0)
    expect(measure("trouble")).toBe(1)
    expect(measure("oats")).toBe(1)
    expect(measure("troubles")).toBe(2)
    expect(measure("private")).toBe(2)
  })

  it("treats y after a consonant as a vowel and a leading y as a consonant", () => {
    expect(measure("syzygy")).toBe(2)
    expect(measure("yes")).toBe(1)
  })
})