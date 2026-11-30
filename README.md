# PodMind

![CI](https://github.com/ryanluongLL/PodMind/actions/workflows/ci.yml/badge.svg)

Learn English from real podcasts. PodMind turns episodes into timestamped transcripts, lets you click any word to see what it means **in that sentence**, saves it with its context, and schedules reviews with spaced repetition.

**Live demo:** [pod-mind-web.vercel.app](https://pod-mind-web.vercel.app)

## Features

* **Build a library** by searching iTunes, pasting an RSS feed, or browsing topics on the Discover page, which scores each show for learners (episode length, release schedule, whether it is made for learners)
* **Transcripts that follow the audio.** Each line highlights as it is spoken, and clicking a line jumps the player there
* **Word lookup that understands context.** "bank" in *deposit money at the bank* and "bank" in *the bank of the river* get different meanings and translations
* **Real example sentences** pulled from other episodes in the library, each one playable at the moment it was spoken
* **Spaced repetition review** with SM-2 (the algorithm behind Anki), streaks, and a daily listening goal
* **CEFR difficulty (A1 to C2)** for every transcribed episode, from readability and speaking speed
* **Semantic search** across every transcript with pgvector
* **A measured search benchmark** comparing a from-scratch BM25 engine, semantic search, and a hybrid of both (see below)
* **Low cost by design.** Free publisher transcripts come first, paid transcription is the fallback, and a daily cap keeps the worst case bill fixed
* **No account needed.** The podcast library is shared, and personal progress stays in the browser

## Architecture

![PodMind architecture: the browser talks to an Express API backed by PostgreSQL and a Redis job queue; a worker gets timed transcripts from the podcast feed or a Whisper provider; DeepL and iTunes are outside services](docs/architecture_excalidraw.png)

Transcribing is slow, so it runs as a background job. The API puts the episode on a Redis queue (BullMQ). The worker downloads the audio and compresses it to 16 kbps with ffmpeg for the player, then gets a timed transcript (see below) and stores 500 word chunks with embeddings for search. A unique constraint on the transcript row means two people clicking Transcribe at the same moment still start only one job, and a failed transcript can be requested again.

## Keeping costs near zero

Transcription is the only part of PodMind that costs real money, so the worker tries the cheapest source first:

1. **The publisher's own transcript, for free.** Many feeds link a timed transcript with the Podcasting 2.0 `<podcast:transcript>` tag. PodMind saves that link when a podcast is added, then downloads and parses it (VTT, SRT, or JSON) into the same timed segments Whisper would return. Word level cues are merged into sentence sized lines for the player.
2. **Groq Whisper, as the fallback.** Only when a feed has no usable transcript does the audio go to Whisper Large v3 Turbo on Groq, about 9 times cheaper than OpenAI's `whisper-1`. Providers sit behind one small interface, and OpenAI still works when only its key is set.
3. **A daily cap.** PodMind has no accounts, so anyone could press Transcribe. Paid audio minutes in the last 24 hours are capped (`DAILY_PAID_TRANSCRIPTION_MINUTES`, default 120). The API answers 429 with a clear message once the cap is reached, and the worker checks the episode's real length before paying. Free feed transcripts never count against it.

Every transcript records where it came from (`feed`, `groq`, or `openai`) and how many seconds were paid for, so the savings can be measured, not guessed. Translation stays within DeepL's free tier because each word meaning is translated once and cached.

## How word lookup works

Clicking a word does not call a language model. The meaning is chosen by classic NLP running on the server, and DeepL is used only for the final translation, cached per meaning.

![How word lookup works: the browser sends the word and its sentence to the API; the API tags the sentence, loads WordNet meanings and word frequencies from PostgreSQL, picks the meaning with weighted Lesk, checks the translation cache and calls DeepL only on a miss, finds example sentences in transcripts, and returns the meaning, translation, rarity, and examples](docs/sequence_diagram.png)

1. **Tagging.** wink-nlp tags the whole sentence, so "run" in *a morning run* is a noun and "run" in *I run every day* is a verb.
2. **Choosing the meaning.** A weighted version of the Lesk algorithm compares the sentence with each WordNet definition. Shared words count more when they are rare (weighted by their rank in a 50,000 word frequency list), plus a bonus for the right part of speech and a small preference for common meanings.
3. **Translating.** DeepL gets the word with the sentence as context. The result is cached under the word *and* the chosen meaning, so each meaning is translated once and then served from Postgres.
4. **Rarity and examples.** The frequency rank becomes a "very common" to "rare" label, and example sentences are found in finished transcripts by matching every inflected form ("bank", "banks", "banked").

Episode difficulty works the same way, without a model: the Flesch reading ease score of the transcript maps to a CEFR band, then speaking speed moves it one band easier (under 110 words per minute) or harder (over 165).

## Search benchmark

A learner who wants to hear a topic again rarely remembers the exact words that were said. They remember the idea. So the question this benchmark answers is: **how well does each kind of search find a passage from a paraphrased description of it, and what does it cost?**

### The engines

| Engine | How it works |
|---|---|
| **BM25** | Written from scratch in `src/search/`: a tokenizer, a Porter stemmer that passes every example in Porter's 1980 paper, an inverted index of posting lists in typed arrays, BM25 scoring (k1 = 1.2, b = 0.75), and a min heap that picks the top k in O(n log k) |
| **BM25, no stemming** | The same engine with the stemmer off, to measure what stemming is worth |
| **Semantic** | all-MiniLM-L6-v2 embeddings (384 dimensions), run locally with transformers.js. Exact cosine search over every passage, since 23,527 vectors is too few to need an approximate index |
| **Hybrid** | Reciprocal Rank Fusion (Cormack et al., 2009, K = 60) of the BM25 and semantic top 50. It fuses ranks, not scores, so the two engines' very different score scales do not matter |

### The data

* **Corpus:** 399 episodes from two shows that publish their own transcripts (Podnews and Buzzcast), cut into **23,527 passages** of about 80 words, 2.4 million words in total. The episode list and a hash of each episode's text are pinned in `corpus-manifest.json`, so new episodes never change the results and an edited transcript is detected. The transcripts themselves are never committed, since they belong to the publishers.
* **Queries:** 60, sampled with a fixed seed, 30 per show so the larger show cannot dominate. Passages that are mostly ad reads or repeated intros are skipped automatically: any 8 word run that appears in 5 or more episodes of a show counts as boilerplate. Each query describes its passage **in different words**, and a checker warns when a query copies more than 60% of its passage's words, since copied wording would unfairly favor keyword search.
* **Relevance judgments:** a query usually has more than one right answer, so the top 5 results of BM25, semantic, and hybrid were pooled (676 passages) and each was judged, the method TREC uses. This added 69 relevant passages, about 2.1 per query.

### Results

Apple M1, Node 26, each query timed 5 times after a warm up.

| Engine | Recall@10 | MRR@10 | Queries answered in top 10 | Recall@100 | p50 | p95 |
|---|---|---|---|---|---|---|
| BM25 | 0.320 | 0.307 | 27 of 60 | 0.491 | 0.11 ms | 0.34 ms |
| BM25, no stemming | 0.252 | 0.226 | 25 of 60 | 0.388 | 0.05 ms | 0.17 ms |
| Semantic | 0.284 | 0.298 | 28 of 60 | 0.529 | 11.6 ms | 12.3 ms |
| **Hybrid (RRF)** | **0.425** | **0.331** | **35 of 60** | **0.617** | 11.9 ms | 12.5 ms |

### What it shows

1. **Hybrid search wins on every quality measure,** raising recall@10 from 0.32 to 0.43 and answering 35 queries instead of 27 or 28. Keyword and semantic search fail on different queries: semantic finds "hiding and finding containers outdoors" (a passage about geocaching), while BM25 finds exact names that the small embedding model blurs.
2. **Semantic search reaches deeper but ranks less sharply.** It has the best recall@100 of the single engines (0.53), yet lower recall@10 than BM25. The right passage is often close, just outside the first page.
3. **Meaning costs about 12 ms per query,** almost all of it running the model on the query. Comparing against all 23,527 passage vectors is the cheap part. BM25 answers in a third of a millisecond.
4. **The answer key matters as much as the engines.** Before pooling, with one labeled passage per query, every engine scored about 0.17 recall@10. Most of those "misses" were good answers nobody had labeled.

### Limits

* **The stemming comparison is biased.** The no-stemming engine was not in the judging pool, so its unique results were never judged and count as wrong. The direction matches the unbiased strict run, where stemming raised recall@100 from 0.28 to 0.42, but the exact gap above should not be trusted.
* **Pooling misses what no pooled engine found.** A relevant passage outside every engine's top 5 is still counted as not relevant, so all recall numbers are lower bounds.
* **One judge, one pass.** Each passage was judged once, with no second judge to measure agreement.
* **Two shows about one topic** (the podcast industry) and 60 queries. A difference of two or three queries between engines is within noise.

### Running it

The engine code is unit tested in CI. The benchmark itself runs locally, because the embedding model and its runtime are kept out of the npm workspaces so CI and the production build never download them.

```bash
npm install --prefix tools/embedder           # the local embedding model, once
npm run bench:corpus --workspace server       # download transcripts, build the pinned corpus
npm run bench:run --workspace server          # score every engine, write results.json
```

The first semantic run embeds every passage (about 15 minutes on an M1) and caches the vectors, so later runs start in under a second.

## Testing and CI

Every pull request runs four required checks on GitHub Actions. Nothing merges into `main` unless all of them pass.

| Check | What it covers |
|---|---|
| **Lint, types, unit tests, build** | ESLint, strict TypeScript for both apps, 277 unit tests (238 server, 39 web) with coverage limits, and production builds |
| **Integration tests** | 63 tests that send real HTTP requests to the Express routes, backed by a fresh PostgreSQL 16 + pgvector database. DeepL, OpenAI, Groq, and Redis are replaced with fakes |
| **End to end tests** | 14 Playwright tests in Chromium against a production build and the real API: onboarding, adding and hiding podcasts, word lookup, saving, review, the daily transcription limit, and persistence. All internet access is blocked, and DeepL and the RSS feed are local fakes |
| **Performance budgets** | API speed limits under load on a 200 podcast library, JavaScript size limits per page, and Lighthouse scores (performance and best practices at least 0.9, accessibility 1.0) |

No test ever calls a paid API: transcription providers are replaced with fakes, and the browser tests run with paid transcription turned off.

The tests have caught real bugs: audio seeking that hung on suffix byte ranges, malformed IDs returning 500 instead of 404, an API that could not start without Redis, text that failed WCAG contrast, failed transcripts that could never be retried, and a library list that would not show an N+1 query slowdown until the load test was given realistic data.

## Tech stack

| Area | Tools |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, TanStack Query, CSS Modules |
| Backend | Node.js 24, Express 5, TypeScript, BullMQ, ffmpeg |
| Data | PostgreSQL 16, pgvector (HNSW index), Redis |
| Language | wink-nlp, WordNet 3.1, OpenSubtitles frequency list, DeepL |
| Speech and search | Podcasting 2.0 transcripts, Groq Whisper Large v3 Turbo (OpenAI Whisper fallback), OpenAI embeddings |
| Search benchmark | BM25 and Porter stemmer written from scratch, all-MiniLM-L6-v2 via transformers.js, Reciprocal Rank Fusion |
| Testing | Vitest, Supertest, Playwright, autocannon, Lighthouse CI |
| CI | GitHub Actions with a branch ruleset on `main` |

## Project structure

```
apps/
  server/                 Express API and transcription worker
    src/routes/           HTTP routes
    src/nlp/              Tagging, Lesk, example ranking, inflections
    src/search/           BM25, Porter stemmer, top k heap, semantic and hybrid search
    src/bench/            Search benchmark: corpus, queries, judging, metrics
    src/jobs/             BullMQ queue and transcription worker
    src/transcripts/      Feed transcript parsing (VTT, SRT, JSON) and download
    src/services/         Transcription providers, daily cap, DeepL, embeddings
    src/scrapers/         RSS feed reader
    src/db/migrations/    SQL schema
    src/scripts/          WordNet and frequency list import
    src/integration/      Integration tests
    src/e2e/              Test server and fake outside services
    src/perf/             API load test and budgets
  web/                    Next.js app
    app/                  Pages and components
    lib/                  API client, local storage store, player
    e2e/                  Playwright tests
    scripts/              JavaScript size check
tools/
  embedder/               Local embedding model for the benchmark (not an npm workspace)
.github/workflows/ci.yml  CI pipeline
docker-compose.yml        PostgreSQL + pgvector and Redis for local development
```

## Running locally

**You need:** Node.js 24 and Docker Desktop.

**1. Install and start the databases**

```bash
npm install
docker compose up -d
```

**2. Create the schema** by running every migration in order

```bash
for f in apps/server/src/db/migrations/*.sql; do
  docker compose exec -T postgres psql -U podmind -d podmind < "$f"
done
```

**3. Add environment files**

`apps/server/.env`

```env
DATABASE_URL=postgresql://podmind:podmind@localhost:5432/podmind
REDIS_URL=redis://localhost:6379
PORT=3001
FRONTEND_URL=http://localhost:3000
DEEPL_API_KEY=your_key
OPENAI_API_KEY=your_key
GROQ_API_KEY=your_key
DAILY_PAID_TRANSCRIPTION_MINUTES=120
```

`GROQ_API_KEY` is optional: without it, transcription falls back to OpenAI. Set `DAILY_PAID_TRANSCRIPTION_MINUTES=0` to allow only free feed transcripts. `TRANSCRIPTION_PROVIDER=groq` or `openai` forces one provider. `OPENAI_API_KEY` is also used for search embeddings.

`apps/web/.env.local`

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

**4. Load the dictionary** (once, takes a few minutes)

```bash
cd apps/server
npx tsx src/scripts/ingest-wordnet.ts
npx tsx src/scripts/ingest-frequency.ts
cd ../..
```

**5. Start the app** in two terminals

```bash
npm run dev --workspace server
```

```bash
npm run dev --workspace web
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

Run from the repo root.

| Command | What it does |
|---|---|
| `npm run check` | Lint, typecheck, unit tests with coverage, and both builds |
| `npm run test:integration` | Integration tests (needs Docker running) |
| `npm run test:e2e` | Playwright end to end tests (needs Docker running) |
| `npm run perf:api` | API load test against its budgets |
| `npm run perf:bundle` | JavaScript size per page, after a build |
| `npm run perf:lighthouse` | Lighthouse scores for the main pages |
| `npm run bench:corpus --workspace server` | Build the pinned benchmark corpus from the feeds |
| `npm run bench:sample --workspace server` | Sample passages for new queries (seeded) |
| `npm run bench:check --workspace server` | Validate the query set and flag copied wording |
| `npm run bench:pool --workspace server` | Pool each engine's top results for judging |
| `npm run bench:judge --workspace server` | Merge relevance judgments into the answer key |
| `npm run bench:run --workspace server` | Score every engine and write `results.json` |

## About

Built by Luan Luong

* GitHub: [@ryanluongLL](https://github.com/ryanluongLL)
* LinkedIn: [Luan Luong](https://www.linkedin.com/in/luan-luong-132776314/)
* Email: [luanluongforwork@gmail.com](mailto:luanluongforwork@gmail.com)