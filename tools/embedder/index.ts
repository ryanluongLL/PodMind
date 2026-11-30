import { pipeline } from "@huggingface/transformers"

/// Runs the all-MiniLM-L6-v2 sentence embedding model locally with
/// transformers.js (ONNX Runtime under the hood). Free, no API key, and the
/// same model gives the same vectors on any machine, so anyone can repeat the
/// benchmark. The model files (about 90 MB) download from Hugging Face on the
/// first run and are cached after that.
///
/// MiniLM was trained for exactly this, matching short questions to the
/// passages that answer them. It reads at most 256 word pieces; benchmark
/// passages are about 80 words, well inside that.

export const MODEL = "Xenova/all-MiniLM-L6-v2"
export const DIMENSIONS = 384

/// Same shape as Embedder in apps/server/src/search/semantic.ts. Repeated
/// here rather than imported, so this package stands on its own.
export interface Embedder {
  model: string
  dimensions: number
  embed(texts: string[]): Promise<Float32Array[]>
}

export async function createLocalEmbedder(): Promise<Embedder> {
  const extractor = await pipeline("feature-extraction", MODEL, { dtype: "fp32" })

  return {
    model: MODEL,
    dimensions: DIMENSIONS,
    async embed(texts: string[]): Promise<Float32Array[]> {
      if (texts.length === 0) {
        return []
      }
      /// Mean pooling over the word pieces, then scaled to length 1, which is
      /// how this model was trained to be used
      const output = await extractor(texts, { pooling: "mean", normalize: true })
      const data = output.data as Float32Array
      if (data.length !== texts.length * DIMENSIONS) {
        throw new Error(`Expected ${texts.length * DIMENSIONS} numbers from the model, got ${data.length}`)
      }
      const vectors: Float32Array[] = []
      for (let i = 0; i < texts.length; i++) {
        vectors.push(data.slice(i * DIMENSIONS, (i + 1) * DIMENSIONS))
      }
      return vectors
    },
  }
}