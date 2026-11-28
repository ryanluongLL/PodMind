import { DEFAULT_TOKENIZE, tokenize, type TokenizeOptions } from "./tokenize.js"
import { topK } from "./topK.js"
import type { SearchDocument, SearchEngine, SearchHit } from "./types.js"

/// BM25 ranking over an in-memory inverted index, written from scratch.
///
/// The index maps each term to a posting list: the documents that contain it
/// and how often. A query only touches the posting lists of its own terms, so
/// search cost grows with how common the query words are, not with corpus size.
///
/// BM25 scores a document for one query term as
///
///   idf(term) * tf * (k1 + 1) / (tf + k1 * (1 - b + b * docLength / avgDocLength))
///
/// and adds that up over the query terms.
///   idf  rewards rare terms: "geocaching" says more than "podcast"
///   tf   rewards repeats, but k1 makes each extra repeat count for less
///   b    stops long passages winning just for having more words
/// The idf is the Lucene form, ln(1 + (N - df + 0.5) / (df + 0.5)), which is
/// never negative, so a term in most documents can not push a score down.

export interface Bm25Options {
  k1: number
  b: number
  tokenize: TokenizeOptions
}

export const DEFAULT_BM25: Bm25Options = { k1: 1.2, b: 0.75, tokenize: DEFAULT_TOKENIZE }

/// One term's postings, packed into typed arrays once the index is built.
/// Document numbers are in increasing order because documents are added in order.
interface PostingList {
  docs: Int32Array
  freqs: Int32Array
}

export interface IndexStats {
  documents: number
  terms: number
  postings: number
  avgDocLength: number
}

export class Bm25Index {
  private readonly options: Bm25Options
  private ids: string[] = []
  private docLengths = new Float64Array(0)
  private avgDocLength = 0
  private postings = new Map<string, PostingList>()
  private scores = new Float64Array(0)

  constructor(options: Partial<Bm25Options> = {}) {
    this.options = { ...DEFAULT_BM25, ...options }
  }

  build(documents: SearchDocument[]): void {
    const building = new Map<string, { docs: number[]; freqs: number[] }>()
    this.ids = documents.map((document) => document.id)
    this.docLengths = new Float64Array(documents.length)
    let totalLength = 0

    documents.forEach((document, doc) => {
      const terms = tokenize(document.text, this.options.tokenize)
      this.docLengths[doc] = terms.length
      totalLength += terms.length

      const counts = new Map<string, number>()
      for (const term of terms) {
        counts.set(term, (counts.get(term) ?? 0) + 1)
      }
      for (const [term, freq] of counts) {
        let list = building.get(term)
        if (list === undefined) {
          list = { docs: [], freqs: [] }
          building.set(term, list)
        }
        list.docs.push(doc)
        list.freqs.push(freq)
      }
    })

    this.postings = new Map()
    for (const [term, list] of building) {
      this.postings.set(term, { docs: Int32Array.from(list.docs), freqs: Int32Array.from(list.freqs) })
    }
    this.avgDocLength = documents.length > 0 ? totalLength / documents.length : 0
    this.scores = new Float64Array(documents.length)
  }

  idf(term: string): number {
    const list = this.postings.get(term)
    const df = list === undefined ? 0 : list.docs.length
    const n = this.ids.length
    return Math.log(1 + (n - df + 0.5) / (df + 0.5))
  }

  search(query: string, k: number): SearchHit[] {
    const { k1, b } = this.options
    /// A word typed twice in a query counts once
    const terms = new Set(tokenize(query, this.options.tokenize))
    const touched: number[] = []

    for (const term of terms) {
      const list = this.postings.get(term)
      if (list === undefined) {
        continue
      }
      const idf = this.idf(term)
      for (let i = 0; i < list.docs.length; i++) {
        const doc = list.docs[i] as number
        const tf = list.freqs[i] as number
        const lengthNorm = 1 - b + (b * (this.docLengths[doc] as number)) / this.avgDocLength
        if (this.scores[doc] === 0) {
          touched.push(doc)
        }
        this.scores[doc] = (this.scores[doc] as number) + (idf * tf * (k1 + 1)) / (tf + k1 * lengthNorm)
      }
    }

    const best = topK(touched, this.scores, k)
    /// Reset only what this query changed, so the next query starts clean
    /// without clearing an array the size of the whole corpus
    for (const doc of touched) {
      this.scores[doc] = 0
    }
    return best.map((ranked) => ({ id: this.ids[ranked.doc] as string, score: ranked.score }))
  }

  stats(): IndexStats {
    let postings = 0
    for (const list of this.postings.values()) {
      postings += list.docs.length
    }
    return {
      documents: this.ids.length,
      terms: this.postings.size,
      postings,
      avgDocLength: this.avgDocLength,
    }
  }
}

/// The index behind the shared SearchEngine shape, so the benchmark can run it
/// next to the Postgres engines
export class Bm25Engine implements SearchEngine {
  readonly name: string
  readonly index: Bm25Index

  constructor(name: string, options: Partial<Bm25Options> = {}) {
    this.name = name
    this.index = new Bm25Index(options)
  }

  async build(documents: SearchDocument[]): Promise<void> {
    this.index.build(documents)
  }

  async search(query: string, k: number): Promise<SearchHit[]> {
    return this.index.search(query, k)
  }
}