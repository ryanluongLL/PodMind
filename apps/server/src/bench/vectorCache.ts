import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import type { VectorCache } from "../search/semantic.js"
import { DATA_DIR } from "./benchFiles.js"

/// Saves passage vectors as raw 32 bit floats in bench-data/vectors, one file
/// per model and corpus. 23,527 passages of 384 floats is about 36 MB, and
/// loading it takes well under a second instead of minutes of embedding.
/// Gitignored with the rest of bench-data.

const VECTOR_DIR = path.join(DATA_DIR, "vectors")

export const fileVectorCache: VectorCache = {
  async load(key, floats) {
    const file = path.join(VECTOR_DIR, `${key}.f32`)
    if (!existsSync(file)) {
      return null
    }
    const buffer = await readFile(file)
    if (buffer.byteLength !== floats * 4) {
      return null
    }
    /// Copy into a fresh, aligned buffer, since a file buffer may start at
    /// an offset a Float32Array can not use
    const copy = new Uint8Array(buffer.byteLength)
    copy.set(buffer)
    return new Float32Array(copy.buffer)
  },

  async save(key, vectors) {
    await mkdir(VECTOR_DIR, { recursive: true })
    await writeFile(path.join(VECTOR_DIR, `${key}.f32`), Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength))
  },
}