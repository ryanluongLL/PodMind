import { readCorpus, readQuerySet } from "./benchFiles.js"
import type { Passage } from "./corpus.js"
import { validateQuerySet } from "./queries.js"

/// Checks queries.json against the corpus and prints every problem.
/// Exits with an error when anything blocks the benchmark, so it can run in CI.
///
///   npm run bench:check --workspace server

async function main(): Promise<void> {
  const [set, corpus] = await Promise.all([readQuerySet(), readCorpus()])
  const passages = new Map<string, Passage>(corpus.map((p) => [p.id, p]))
  const problems = validateQuerySet(set, passages)

  const filled = set.queries.filter((q) => q.query.trim() !== "").length
  console.log(`${filled} of ${set.queries.length} queries written`)

  for (const problem of problems) {
    const label = problem.kind === "error" ? "ERROR  " : "warning"
    console.log(`${label} ${problem.id}: ${problem.message}`)
  }

  const errors = problems.filter((p) => p.kind === "error").length
  const warnings = problems.length - errors
  console.log(`\n${errors} errors, ${warnings} warnings`)
  if (errors > 0) {
    process.exit(1)
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})