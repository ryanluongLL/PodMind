import os from "node:os"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { Bm25Engine } from "../search/bm25.js"
import { HybridEngine } from "../search/hybrid.js"
import { SemanticEngine, type Embedder } from "../search/semantic.js"
import type { SearchEngine } from "../search/types.js"
import { SERVER_ROOT, readCorpus, readQuerySet } from "./benchFiles.js"
import { loadLocalEmbedder } from "./loadEmbedder.js"
import { fileVectorCache } from "./vectorCache.js"
import {
  CUTOFF,
  DEEP_CUTOFF,
  firstRelevantRank,
  summarize,
  type QueryResult,
  type Summary,
} from "./metrics.js"

/// Runs every labeled query against every engine and reports recall@10,
/// MRR@10, lenient hit rates, recall@100, and search latency.
///
///   npm run bench:run --workspace server
///
/// Writes src/bench/results.json (scores only, no transcript text, committed)
/// and prints the queries each engine missed, to see why.

/// Each query runs this many times after one warm up, so p95 has enough
/// samples to mean something and one slow run (garbage collection) can not
/// decide the result
const TIMED_RUNS = 5

const RESULTS_FILE = path.join(import.meta.dirname, "results.json")

/// Prints embedding progress on one line that updates in place
function showProgress(done: number, total: number): void {
  process.stdout.write(`\r  embedding passages ${done} / ${total}`)
  if (done === total) {
    process.stdout.write("\n")
  }
}

/// The engines to compare. Stemming off is kept as an ablation: it shows
/// what the stemmer adds, measured instead of assumed. Semantic and hybrid
/// search run only when the local embedding model is installed.
function engines(embedder: Embedder | null): SearchEngine[] {
  const list: SearchEngine[] = [
    new Bm25Engine("bm25", {}),
    new Bm25Engine("bm25-no-stem", { tokenize: { stem: false } }),
  ]
  if (embedder !== null) {
    const semanticOptions = { cache: fileVectorCache, onProgress: showProgress }
    list.push(new SemanticEngine("semantic", embedder, semanticOptions))
    list.push(
      new HybridEngine("hybrid-rrf", [
        new Bm25Engine("bm25", {}),
        new SemanticEngine("semantic", embedder, semanticOptions),
      ])
    )
  }
  return list
}

interface EngineReport {
  engine: string
  buildMs: number
  overall: Summary
  byFeed: Record<string, Summary>
}

function round(value: number, places: number): number {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

function tidy(summary: Summary): Summary {
  return {
    queries: summary.queries,
    recallAt10: round(summary.recallAt10, 3),
    mrrAt10: round(summary.mrrAt10, 3),
    neighborHitAt10: round(summary.neighborHitAt10, 3),
    episodeHitAt10: round(summary.episodeHitAt10, 3),
    recallAt100: round(summary.recallAt100, 3),
    p50Ms: round(summary.p50Ms, 3),
    p95Ms: round(summary.p95Ms, 3),
  }
}

async function main(): Promise<void> {
  const [corpus, querySet] = await Promise.all([readCorpus(), readQuerySet()])
  const queries = querySet.queries.filter((q) => q.query.trim() !== "")
  const documents = corpus.map((p) => ({ id: p.id, text: p.text }))
  console.log(`${documents.length} passages, ${queries.length} queries, top ${CUTOFF}\n`)

  const embedder = await loadLocalEmbedder()
  if (embedder === null) {
    console.log("Semantic and hybrid search skipped: the embedding model is not installed.")
    console.log("To add them, run: npm install --prefix tools/embedder\n")
  } else {
    console.log(`Embedding model: ${embedder.model} (${embedder.dimensions} dimensions)\n`)
  }

  const reports: EngineReport[] = []
  for (const engine of engines(embedder)) {
    const buildStart = performance.now()
    await engine.build(documents)
    const buildMs = performance.now() - buildStart

    const results: QueryResult[] = []
    for (const q of queries) {
      await engine.search(q.query, CUTOFF)
      const latenciesMs: number[] = []
      for (let run = 0; run < TIMED_RUNS; run++) {
        const start = performance.now()
        await engine.search(q.query, CUTOFF)
        latenciesMs.push(performance.now() - start)
      }
      /// One untimed, deeper search for recall@100. Latency is always timed
      /// at the top 10, which is what a learner's results page asks for.
      const deep = await engine.search(q.query, DEEP_CUTOFF)
      const retrieved = deep.map((hit) => hit.id)
      results.push({ queryId: q.id, feed: q.feed, retrieved, relevant: q.relevant, latenciesMs })
    }

    const feeds = [...new Set(results.map((r) => r.feed))].sort()
    const byFeed: Record<string, Summary> = {}
    for (const feed of feeds) {
      byFeed[feed] = tidy(summarize(results.filter((r) => r.feed === feed)))
    }
    const report: EngineReport = {
      engine: engine.name,
      buildMs: round(buildMs, 1),
      overall: tidy(summarize(results)),
      byFeed,
    }
    reports.push(report)

    const missed = results.filter((r) => firstRelevantRank(r.retrieved, r.relevant, CUTOFF) === null)
    console.log(`${engine.name}: missed ${missed.length} of ${results.length}`)
    for (const miss of missed) {
      const q = queries.find((query) => query.id === miss.queryId)
      console.log(`  ${miss.queryId}  ${q?.query ?? ""}`)
    }
    console.log("")
  }

  const columns: [string, (r: EngineReport) => string][] = [
    ["recall@10", (r) => r.overall.recallAt10.toFixed(3)],
    ["MRR@10", (r) => r.overall.mrrAt10.toFixed(3)],
    ["neighbor@10", (r) => r.overall.neighborHitAt10.toFixed(3)],
    ["episode@10", (r) => r.overall.episodeHitAt10.toFixed(3)],
    ["recall@100", (r) => r.overall.recallAt100.toFixed(3)],
    ["p50 ms", (r) => r.overall.p50Ms.toFixed(3)],
    ["p95 ms", (r) => r.overall.p95Ms.toFixed(3)],
    ["build ms", (r) => r.buildMs.toFixed(0)],
  ]
  const header = ["engine".padEnd(15), ...columns.map(([title]) => title.padStart(12))].join("")
  console.log(header)
  for (const r of reports) {
    console.log([r.engine.padEnd(15), ...columns.map(([, value]) => value(r).padStart(12))].join(""))
  }

  const machine = {
    embeddingModel: embedder?.model ?? null,
    cpu: os.cpus()[0]?.model ?? "unknown",
    cores: os.cpus().length,
    node: process.version,
    platform: `${os.platform()} ${os.arch()}`,
  }
  await writeFile(
    RESULTS_FILE,
    JSON.stringify({ ranAt: new Date().toISOString(), machine, cutoff: CUTOFF, timedRuns: TIMED_RUNS, reports }, null, 2) + "\n"
  )
  console.log(`\nMachine: ${machine.cpu}, ${machine.cores} cores, Node ${machine.node}`)
  console.log(`Wrote ${path.relative(SERVER_ROOT, RESULTS_FILE)}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})