import { existsSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import {
  LABEL_SHEET_FILE,
  QUERIES_FILE,
  SERVER_ROOT,
  clock,
  readCorpus,
  type CorpusPassage,
} from "./benchFiles.js"
import { queryIdFor, samplePassages, templateFor } from "./queries.js"

/// Picks the passages to write queries for, and writes two files:
///   src/bench/queries.json   the template you fill in (committed, no transcript text)
///   bench-data/to-label.md   the passages to read while writing (gitignored)
///
///   npm run bench:sample --workspace server
///   npm run bench:sample --workspace server -- --force    replace an existing queries.json

/// Changing the seed or the count picks different passages, so both are
/// recorded in queries.json for anyone repeating the sample.
const SEED = 20261121
const PER_FEED = 30

function labelSheet(sample: CorpusPassage[]): string {
  const lines = [
    "# Passages to write queries for",
    "",
    "For each passage, write the question a learner would type to find it, in queries.json",
    "under the matching id. Use your own words, not phrases copied from the passage.",
    "This file holds publisher transcripts, so it stays out of git.",
    "",
  ]
  sample.forEach((passage, index) => {
    lines.push(`## ${queryIdFor(index)}`)
    lines.push("")
    lines.push(`Show: ${passage.feed} | Episode: ${passage.episodeTitle} | At ${clock(passage.start)}`)
    lines.push("")
    lines.push(passage.text)
    lines.push("")
  })
  return lines.join("\n")
}

async function main(): Promise<void> {
  const force = process.argv.includes("--force")
  if (existsSync(QUERIES_FILE) && !force) {
    throw new Error(
      "queries.json already exists and may hold your labels. Add --force to replace it."
    )
  }

  const corpus = await readCorpus()
  const result = samplePassages(corpus, PER_FEED, SEED)
  const sample = result.sample as CorpusPassage[]

  await writeFile(QUERIES_FILE, JSON.stringify(templateFor(sample, SEED, PER_FEED), null, 2) + "\n")
  await writeFile(LABEL_SHEET_FILE, labelSheet(sample))

  const byFeed = new Map<string, number>()
  for (const passage of sample) {
    byFeed.set(passage.feed, (byFeed.get(passage.feed) ?? 0) + 1)
  }
  console.log(`Sampled ${sample.length} passages (seed ${SEED}):`)
  for (const [feed, count] of byFeed) {
    const skipped = result.skippedBoilerplate.get(feed) ?? 0
    console.log(`  ${feed}: ${count} (${skipped} passages left out as ads or repeated intros)`)
  }
  console.log(`Read:  ${path.relative(SERVER_ROOT, LABEL_SHEET_FILE)}`)
  console.log(`Fill:  ${path.relative(SERVER_ROOT, QUERIES_FILE)}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})