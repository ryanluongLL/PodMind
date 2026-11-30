import { existsSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import type { Embedder } from "../search/semantic.js"

/// The embedding model lives in tools/embedder, a separate package that is
/// not an npm workspace, so CI and the Render build never download its
/// machine learning runtime. This loads it only when it has been installed:
///
///   npm install --prefix tools/embedder
///
/// The path is built at runtime on purpose, so TypeScript does not try to
/// type check a package that CI has not installed.

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..")
const EMBEDDER_DIR = path.join(REPO_ROOT, "tools", "embedder")

export async function loadLocalEmbedder(): Promise<Embedder | null> {
  if (!existsSync(path.join(EMBEDDER_DIR, "node_modules", "@huggingface", "transformers"))) {
    return null
  }
  const modulePath = pathToFileURL(path.join(EMBEDDER_DIR, "index.ts")).href
  const loaded = (await import(modulePath)) as { createLocalEmbedder: () => Promise<Embedder> }
  return loaded.createLocalEmbedder()
}