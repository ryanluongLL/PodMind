import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import type { Passage } from "./corpus.js"
import type { QuerySet } from "./queries.js"

/// Where the benchmark keeps its files, and how to read them. Shared by the
/// scripts so they never disagree about a path.

export const SERVER_ROOT = path.resolve(import.meta.dirname, "../..")
export const DATA_DIR = path.join(SERVER_ROOT, "bench-data")
export const CORPUS_FILE = path.join(DATA_DIR, "corpus.jsonl")
export const LABEL_SHEET_FILE = path.join(DATA_DIR, "to-label.md")
export const QUERIES_FILE = path.join(import.meta.dirname, "queries.json")

export interface CorpusPassage extends Passage {
  episodeTitle: string
}

export async function readCorpus(): Promise<CorpusPassage[]> {
  if (!existsSync(CORPUS_FILE)) {
    throw new Error("No corpus yet. Run: npm run bench:corpus --workspace server")
  }
  const raw = await readFile(CORPUS_FILE, "utf8")
  return raw
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as CorpusPassage)
}

export async function readQuerySet(): Promise<QuerySet> {
  if (!existsSync(QUERIES_FILE)) {
    throw new Error("No queries yet. Run: npm run bench:sample --workspace server")
  }
  return JSON.parse(await readFile(QUERIES_FILE, "utf8")) as QuerySet
}

/// 754.2 seconds becomes "12:34", so the sheet says where in the episode to listen
export function clock(seconds: number): string {
  const whole = Math.floor(seconds)
  const minutes = Math.floor(whole / 60)
  const rest = String(whole % 60).padStart(2, "0")
  return `${minutes}:${rest}`
}