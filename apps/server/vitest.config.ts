import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/integration/**", "node_modules/**"],
    coverage: {
      provider: "v8",
      include: [
        "src/utils/**/*.ts",
        "src/discover/feedPreview.ts",
        "src/nlp/inflections.ts",
        "src/nlp/rankExamples.ts",
        "src/nlp/wordInfo.ts",
        "src/transcripts/feedTranscript.ts",
        "src/transcripts/downloadTranscript.ts",
        "src/services/transcriber.ts",
        "src/bench/corpus.ts",
        "src/bench/queries.ts",
        "src/bench/metrics.ts",
        "src/bench/pooling.ts",
        "src/search/**/*.ts",
      ],
      exclude: ["**/*.test.ts", "src/search/types.ts"],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
})