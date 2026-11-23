/// The podcasts the search benchmark is built from. Every feed here publishes
/// its own transcripts with the Podcasting 2.0 <podcast:transcript> tag, so
/// building the corpus never pays for transcription.
///
/// "key" is a short, stable name used in passage ids and the manifest. Never
/// change a key once queries are labeled against it, or the labels break.

export interface BenchFeed {
  key: string
  url: string
}

export const BENCH_FEEDS: BenchFeed[] = [
  { key: "podnews", url: "https://podnews.net/rss" },
  { key: "buzzcast", url: "https://feeds.buzzsprout.com/231452.rss" },
]