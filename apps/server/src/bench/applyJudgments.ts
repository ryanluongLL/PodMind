import { existsSync } from "node:fs"
import { readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { DATA_DIR, QUERIES_FILE, readQuerySet } from "./benchFiles.js"
import { applyJudgments, type Judgments, type Pools } from "./pooling.js"

/// Reads every bench-data/pool/judgments-*.json, checks each judged passage
/// was in that query's pool, and adds the relevant ones to queries.json.
/// Writes nothing if any file has a problem, so a typo never half applies.
///
///   npm run bench:judge --workspace server

const POOL_DIR = path.join(DATA_DIR, "pool")

async function main(): Promise<void> {
  const poolFile = path.join(POOL_DIR, "pool.json")
  if (!existsSync(poolFile)) {
    throw new Error("No pool yet. Run: npm run bench:pool --workspace server")
  }
  const pools = JSON.parse(await readFile(poolFile, "utf8")) as Pools

  const files = (await readdir(POOL_DIR)).filter((name) => /^judgments-\d+\.json$/.test(name)).sort()
  if (files.length === 0) {
    throw new Error("No judgments yet. Save each reply as bench-data/pool/judgments-01.json and so on.")
  }

  const judgments: Judgments = {}
  for (const name of files) {
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(path.join(POOL_DIR, name), "utf8"))
    } catch {
      throw new Error(`${name} is not valid JSON`)
    }
    for (const [queryId, ids] of Object.entries(parsed as Judgments)) {
      if (judgments[queryId] !== undefined) {
        throw new Error(`${queryId} is judged in more than one file`)
      }
      judgments[queryId] = ids
    }
  }

  const set = await readQuerySet()
  const result = applyJudgments(set, pools, judgments)
  if (result.problems.length > 0) {
    for (const problem of result.problems) {
      console.log(`ERROR ${problem.queryId}: ${problem.message}`)
    }
    console.log("\nNothing was written. Fix the judgment files and run again.")
    process.exit(1)
  }

  await writeFile(QUERIES_FILE, JSON.stringify(result.set, null, 2) + "\n")
  const judgedQueries = Object.keys(judgments).length
  const relevantCounts = result.set.queries.map((q) => q.relevant.length)
  const average = relevantCounts.reduce((sum, n) => sum + n, 0) / relevantCounts.length
  console.log(`Read ${files.length} files covering ${judgedQueries} of ${set.queries.length} queries`)
  console.log(`Added ${result.added} relevant passages, ${average.toFixed(1)} relevant per query on average`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})