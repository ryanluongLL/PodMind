function isConsonant(word: string, i: number): boolean {
  const c = word[i]
  if (c === "a" || c === "e" || c === "i" || c === "o" || c === "u") {
    return false
  }
  if (c === "y") {
    if (i === 0) {
      return true
    }
    return !isConsonant(word, i - 1)
  }
  return true
}

export function measure(stem: string): number {
  let m = 0
  let i = 0
  const n = stem.length
  while (i < n && isConsonant(stem, i)) {
    i++
  }
  while (i < n) {
    while (i < n && !isConsonant(stem, i)) {
      i++
    }
    if (i >= n) {
      break
    }
    while (i < n && isConsonant(stem, i)) {
      i++
    }
    m++
  }
  return m
}

function hasVowel(stem: string): boolean {
  for (let i = 0; i < stem.length; i++) {
    if (!isConsonant(stem, i)) {
      return true
    }
  }
  return false
}

function endsWithDoubleConsonant(word: string): boolean {
  const n = word.length
  return n >= 2 && word[n - 1] === word[n - 2] && isConsonant(word, n - 1)
}

/// consonant, vowel, consonant at the end, where the last one is not w, x or
/// y, as in "hop" or "fil". Used to put back an "e" that was removed.
function endsCvc(word: string): boolean {
  const n = word.length
  if (n < 3) {
    return false
  }
  const last = word[n - 1]
  if (last === "w" || last === "x" || last === "y") {
    return false
  }
  return isConsonant(word, n - 3) && !isConsonant(word, n - 2) && isConsonant(word, n - 1)
}

type Rule = [suffix: string, replacement: string]

/// Tries the rules in order. The first rule whose suffix matches decides,
/// even when its measure condition fails, exactly as in the paper.
function applyRules(word: string, rules: Rule[], minMeasure: number): string {
  for (const [suffix, replacement] of rules) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, word.length - suffix.length)
      if (measure(stem) > minMeasure) {
        return stem + replacement
      }
      return word
    }
  }
  return word
}

const STEP2: Rule[] = [
  ["ational", "ate"],
  ["tional", "tion"],
  ["enci", "ence"],
  ["anci", "ance"],
  ["izer", "ize"],
  ["abli", "able"],
  ["alli", "al"],
  ["entli", "ent"],
  ["eli", "e"],
  ["ousli", "ous"],
  ["ization", "ize"],
  ["ation", "ate"],
  ["ator", "ate"],
  ["alism", "al"],
  ["iveness", "ive"],
  ["fulness", "ful"],
  ["ousness", "ous"],
  ["aliti", "al"],
  ["iviti", "ive"],
  ["biliti", "ble"],
]

const STEP3: Rule[] = [
  ["icate", "ic"],
  ["ative", ""],
  ["alize", "al"],
  ["iciti", "ic"],
  ["ical", "ic"],
  ["ful", ""],
  ["ness", ""],
]

/// Longer suffixes come before the shorter ones they end with
/// ("ement" before "ment" before "ent"), so the longest one wins.
const STEP4 = [
  "al", "ance", "ence", "er", "ic", "able", "ible", "ant", "ement", "ment",
  "ent", "ion", "ou", "ism", "ate", "iti", "ous", "ive", "ize",
].sort((a, b) => b.length - a.length)

function step1a(word: string): string {
  if (word.endsWith("sses")) {
    return word.slice(0, -2)
  }
  if (word.endsWith("ies")) {
    return word.slice(0, -2)
  }
  if (word.endsWith("ss")) {
    return word
  }
  if (word.endsWith("s")) {
    return word.slice(0, -1)
  }
  return word
}

function step1b(word: string): string {
  if (word.endsWith("eed")) {
    if (measure(word.slice(0, -3)) > 0) {
      return word.slice(0, -1)
    }
    return word
  }

  let stem: string | null = null
  if (word.endsWith("ed") && hasVowel(word.slice(0, -2))) {
    stem = word.slice(0, -2)
  } else if (word.endsWith("ing") && hasVowel(word.slice(0, -3))) {
    stem = word.slice(0, -3)
  }
  if (stem === null) {
    return word
  }

  /// Tidy up what is left: "conflat" becomes "conflate", "hopp" becomes "hop"
  if (stem.endsWith("at") || stem.endsWith("bl") || stem.endsWith("iz")) {
    return `${stem}e`
  }
  if (endsWithDoubleConsonant(stem)) {
    const last = stem[stem.length - 1]
    if (last !== "l" && last !== "s" && last !== "z") {
      return stem.slice(0, -1)
    }
    return stem
  }
  if (measure(stem) === 1 && endsCvc(stem)) {
    return `${stem}e`
  }
  return stem
}

function step1c(word: string): string {
  if (word.endsWith("y") && hasVowel(word.slice(0, -1))) {
    return `${word.slice(0, -1)}i`
  }
  return word
}

function step4(word: string): string {
  for (const suffix of STEP4) {
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, word.length - suffix.length)
      if (measure(stem) <= 1) {
        return word
      }
      /// "ion" only comes off after s or t: "adoption" yes, "onion" no
      if (suffix === "ion" && !stem.endsWith("s") && !stem.endsWith("t")) {
        return word
      }
      return stem
    }
  }
  return word
}

function step5(word: string): string {
  let result = word
  if (result.endsWith("e")) {
    const stem = result.slice(0, -1)
    const m = measure(stem)
    if (m > 1 || (m === 1 && !endsCvc(stem))) {
      result = stem
    }
  }
  if (measure(result) > 1 && endsWithDoubleConsonant(result) && result.endsWith("l")) {
    result = result.slice(0, -1)
  }
  return result
}

/// Stems one lowercase word. Words of one or two letters are left alone.
export function stem(word: string): string {
  if (word.length <= 2) {
    return word
  }
  let result = step1a(word)
  result = step1b(result)
  result = step1c(result)
  result = applyRules(result, STEP2, 0)
  result = applyRules(result, STEP3, 0)
  result = step4(result)
  result = step5(result)
  return result
}