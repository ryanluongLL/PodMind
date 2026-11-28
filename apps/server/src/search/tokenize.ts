import { stem } from "./porterStemmer.js"

/// Turns text into the terms the search index stores. The same function runs
/// on passages and on queries, so both sides always agree on what a term is.

export interface TokenizeOptions {
  /// Reduce words to their stem, so "editing" matches "edited". On by default.
  /// The benchmark runs with it off too, to measure what stemming is worth.
  stem: boolean
}

export const DEFAULT_TOKENIZE: TokenizeOptions = { stem: true }

/// Words so common they say nothing about what a passage is about. Dropping
/// them makes the index smaller and stops "the" from deciding a ranking.
const STOPWORDS = new Set(
  (
    "a about above after again against all am an and any are as at be because been before being " +
    "below between both but by can could did do does doing down during each few for from further " +
    "had has have having he her here hers herself him himself his how i if in into is it its itself " +
    "just me more most my myself no nor not now of off on once only or other our ours ourselves out " +
    "over own same she should so some such than that the their theirs them themselves then there " +
    "these they this those through to too under until up very was we were what when where which " +
    "while who whom why will with would you your yours yourself yourselves um uh yeah like gonna"
  ).split(" ")
)

export function tokenize(text: string, options: TokenizeOptions = DEFAULT_TOKENIZE): string[] {
  /// "guest's" becomes "guest" and "don't" becomes "dont", so apostrophes
  /// never split one word into two terms
  const cleaned = text.toLowerCase().replace(/['\u2019]s\b/g, "").replace(/['\u2019]/g, "")
  const words = cleaned.match(/[a-z0-9]+/g) ?? []
  const terms: string[] = []
  for (const word of words) {
    if (STOPWORDS.has(word)) {
      continue
    }
    if (options.stem) {
      terms.push(stem(word))
    } else {
      terms.push(word)
    }
  }
  return terms
}