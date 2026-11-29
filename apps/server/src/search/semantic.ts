import { createHash } from "node:crypto"
import { topK } from "./topK.js"
import type { SearchDocument, SearchEngine, SearchHit } from "./types.js"

/// Semantic search: each passage and each query becomes a vector (an
/// embedding) from a language model, placed so that texts with similar
/// meaning end up close together. "hiding and finding containers outdoors"
/// lands near a passage about geocaching even with no word in common, which
/// keyword search can never do.
///
/// Vectors are normalized to length 1, so cosine similarity is just a dot
/// product. Search compares the query with every passage (exact, brute
/// force). For 23,527 passages of 384 numbers that is about 9 million
/// multiply-adds, a few milliseconds, so an approximate index such as HNSW
/// would add complexity without a real speed need at this size.

/// Turns texts into vectors. The real one runs a local model; tests use a fake.
export interface Embedder {
  model: string
  dimensions: number
  embed(texts: string[]): Promise<Float32Array[]>
}

/// Stores computed passage vectors, so the slow embedding runs only once per
/// corpus and model. The key changes whenever the model or any passage does.
export interface VectorCache {
  load(key: string, floats: number): Promise<Float32Array | null>
  save(key: string, vectors: Float32Array): Promise<void>
}

export interface SemanticOptions {
  batchSize: number
  cache?: VectorCache
  onProgress?: (done: number, total: number) => void
}

/// Scales a vector to length 1, in place. A zero vector is left as it is.
export function normalize(vector: Float32Array): Float32Array {
  let sum = 0
  for (let i = 0; i < vector.length; i++) {
    const value = vector[i] as number
    sum += value * value
  }
  const length = Math.sqrt(sum)
  if (length > 0) {
    for (let i = 0; i < vector.length; i++) {
      vector[i] = (vector[i] as number) / length
    }
  }
  return vector
}

/// Identifies one model plus one exact corpus, ids and text in order
export function cacheKeyFor(model: string, documents: SearchDocument[]): string {
  const hash = createHash("sha1")
  hash.update(model)
  for (const document of documents) {
    hash.update("\n")
    hash.update(document.id)
    hash.update("\t")
    hash.update(document.text)
  }
  return hash.digest("hex").slice(0, 16)
}

export class SemanticEngine implements SearchEngine {
  readonly name: string
  private readonly embedder: Embedder
  private readonly options: SemanticOptions
  private ids: string[] = []
  /// Every passage vector back to back: passage i is at [i * d, (i + 1) * d)
  private matrix: Float32Array = new Float32Array(0)
  private allDocs = new Int32Array(0)
  private scores = new Float64Array(0)

  constructor(name: string, embedder: Embedder, options: Partial<SemanticOptions> = {}) {
    this.name = name
    this.embedder = embedder
    this.options = { batchSize: 64, ...options }
  }

  async build(documents: SearchDocument[]): Promise<void> {
    const d = this.embedder.dimensions
    this.ids = documents.map((document) => document.id)
    this.allDocs = Int32Array.from(documents.keys())
    this.scores = new Float64Array(documents.length)

    const key = cacheKeyFor(this.embedder.model, documents)
    const cached = await this.options.cache?.load(key, documents.length * d)
    if (cached) {
      this.matrix = cached
      return
    }

    this.matrix = new Float32Array(documents.length * d)
    for (let start = 0; start < documents.length; start += this.options.batchSize) {
      const batch = documents.slice(start, start + this.options.batchSize)
      const vectors = await this.embedder.embed(batch.map((document) => document.text))
      vectors.forEach((vector, i) => {
        if (vector.length !== d) {
          throw new Error(`Expected ${d} numbers per vector, got ${vector.length}`)
        }
        this.matrix.set(normalize(vector), (start + i) * d)
      })
      this.options.onProgress?.(Math.min(start + batch.length, documents.length), documents.length)
    }
    await this.options.cache?.save(key, this.matrix)
  }

  async search(query: string, k: number): Promise<SearchHit[]> {
    const d = this.embedder.dimensions
    const [embedded] = await this.embedder.embed([query])
    if (embedded === undefined || this.ids.length === 0) {
      return []
    }
    const q = normalize(embedded)
    for (let doc = 0; doc < this.ids.length; doc++) {
      const offset = doc * d
      let dot = 0
      for (let j = 0; j < d; j++) {
        dot += (q[j] as number) * (this.matrix[offset + j] as number)
      }
      this.scores[doc] = dot
    }
    return topK(this.allDocs, this.scores, k).map((ranked) => ({
      id: this.ids[ranked.doc] as string,
      score: ranked.score,
    }))
  }
}