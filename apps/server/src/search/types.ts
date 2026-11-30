/// What every search engine in the benchmark looks like from the outside, so
/// BM25, Postgres full text search, and vector search can be run and scored
/// by the same harness.

export interface SearchDocument {
  id: string
  text: string
}

export interface SearchHit {
  id: string
  score: number
}

export interface SearchEngine {
  name: string
  /// Builds whatever index the engine needs. Called once before any search.
  build(documents: SearchDocument[]): Promise<void>
  /// The k best matches, best first
  search(query: string, k: number): Promise<SearchHit[]>
}