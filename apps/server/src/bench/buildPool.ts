import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { Bm25Engine } from "../search/bm25.js"
import { HybridEngine } from "../search/hybrid.js"
import { SemanticEngine } from "../search/semantic.js"
import type { SearchEngine } from "../search/types.js"
import { DATA_DIR, SERVER_ROOT, clock, readCorpus, readQuerySet, type CorpusPassage } from "./benchFiles.js"
import { loadLocalEmbedder } from "./loadEmbedder.js"
import { BATCH_SIZE, POOL_DEPTH, chunk, poolFor, type Pools } from "./pooling.js"
import type { LabeledQuery } from "./queries.js"
import { fileVectorCache } from "./vectorCache.js"

/// Builds the judging pool: the top POOL_DEPTH results of BM25, semantic, and
/// hybrid search for every query, without repeats.
///
///   npm run bench:pool --workspace server
///
/// Writes, all under bench-data/pool (gitignored, holds transcript text):
///   pool.json        which passages each query's judgments may name
///   batch-01.md ...  the passages to read, BATCH_SIZE queries per file

const POOL_DIR = path.join(DATA_DIR, "pool")

function sheet(batchNumber: number, queries: LabeledQuery[], pools: Pools, passages: Map<string, CorpusPassage>): string {
  const lines = [
    `# Judging batch ${String(batchNumber).padStart(2, "0")}`,
    "",
    "For each query, list the passage ids that answer it: the passage itself says what the",
    "query asks about, enough that a learner jumping there would hear the answer. A passage",
    "on the same broad topic that does not answer the query is not relevant.",
    "Reply as JSON: { \"q001\": [\"passage-id\", ...], ... }, with [] when none answer it.",
    "",
  ]
  for (const q of queries) {
    lines.push(`## ${q.id}: ${q.query}`)
    lines.push("")
    const pool = pools[q.id] ?? []
    if (pool.length === 0) {
      lines.push("(nothing new to judge)")
      lines.push("")
    }
    pool.forEach((id, index) => {
      const passage = passages.get(id)
      lines.push(`[${index + 1}] ${id}  (${passage?.episodeTitle ?? "?"}, at ${clock(passage?.start ?? 0)})`)
      lines.push(passage?.text ?? "(missing)")
      lines.push("")
    })
  }
  return lines.join("\n")
}

async function main(): Promise<void> {
  const [corpus, querySet] = await Promise.all([readCorpus(), readQuerySet()])
  const embedder = await loadLocalEmbedder()
  if (embedder === null) {
    throw new Error("Pooling needs semantic search. Run: npm install --prefix tools/embedder")
  }

  const documents = corpus.map((p) => ({ id: p.id, text: p.text }))
  const passages = new Map(corpus.map((p) => [p.id, p]))
  const engines: SearchEngine[] = [
    new Bm25Engine("bm25"),
    new SemanticEngine("semantic", embedder, { cache: fileVectorCache }),
    new HybridEngine("hybrid-rrf", [
      new Bm25Engine("bm25"),
      new SemanticEngine("semantic", embedder, { cache: fileVectorCache }),
    ]),
  ]
  for (const engine of engines) {
    await engine.build(documents)
  }

  const queries = querySet.queries.filter((q) => q.query.trim() !== "")
  const pools: Pools = {}
  for (const q of queries) {
    const rankings: string[][] = []
    for (const engine of engines) {
      const hits = await engine.search(q.query, POOL_DEPTH)
      rankings.push(hits.map((hit) => hit.id))
    }
    pools[q.id] = poolFor(rankings, q.relevant)
  }

  await mkdir(POOL_DIR, { recursive: true })
  await writeFile(path.join(POOL_DIR, "pool.json"), JSON.stringify(pools, null, 2) + "\n")
  const batches = chunk(queries, BATCH_SIZE)
  for (let i = 0; i < batches.length; i++) {
    const name = `batch-${String(i + 1).padStart(2, "0")}.md`
    await writeFile(path.join(POOL_DIR, name), sheet(i + 1, batches[i] ?? [], pools, passages))
  }

  const total = Object.values(pools).reduce((sum, pool) => sum + pool.length, 0)
  console.log(`Pooled ${total} passages for ${queries.length} queries (${(total / queries.length).toFixed(1)} each)`)
  console.log(`Wrote ${batches.length} batch files to ${path.relative(SERVER_ROOT, POOL_DIR)}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})