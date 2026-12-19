# Anantam Backend Architecture

This document explains how the **Anantam** backend is organized, how offline ingestion stays separated from HTTP serving, and how modules link together across `backend/src/`.

---

## 1. `backend/src/` Folder Responsibilities

- **`config/`**: Loads `.env`, validates env vars with Zod (`env.ts`, including optional `NASA_API_KEY`), and centralizes external data source URLs (`sources.ts`).
- **`routes/`**: Registers `/health` and all `/api/*` feature routes (`missions`, `launches`, `asteroids`, `space-events`, `solar-system`, `telescopes`, `debris`).
- **`controllers/`**: Parses and validates incoming query/path params with Zod, delegates to services, and sends HTTP responses with `ETag`, `Cache-Control`, and `304 Not Modified` handling via `sendWithEtag()`.
- **`services/`**: Holds in-memory caches for all datasets loaded once at startup; performs search, filtering, pagination, dynamic `stale`/`operatingYears` derivation, and ETag hashing. Services never read files per request or call external APIs.
- **`repositories/`**: Defines `MissionsRepository` and `JsonMissionsRepository` (`isro-missions.json` + `mission-overrides.json` + `isro-ingestion-report.json`) so mission storage can be swapped to a database later.
- **`jobs/`**: Standalone ingestion jobs (`*.job.ts`), CLI entrypoints (`*.cli.ts`), shared fetch-compare-save helper (`fetch-job.utils.ts`), and shared CLI runner/HTTP client factory (`cli-runner.ts`).
- **`scrapers/`**: Rate-limited HTTP client (`http-client.ts`), ISRO listing/detail/launch scrapers & normalizer, NASA/NOAA/IMO/ESA parsers, and mission override merging (`override-merger.ts`).
- **`schemas/`**: Zod schemas, shared query/regex/error-formatting helpers (`common.ts`), TypeScript types, and dataset integrity validators (`mission.validator.ts`).
- **`utils/`**: Shared helpers for atomic file I/O (`fs.ts`), ETag/SHA-256/304 responses (`http.ts`), UTC date parsing & validation (`date.ts`), text cleanup & slugification (`text.ts`), URL resolution (`url.ts`), bounded concurrency (`async.ts`), and typed HTTP errors (`errors.ts`).

---

## 2. Core Architectural Principle

Anantam separates **data ingestion** (offline/scheduled) from **HTTP serving** (runtime):

- **Fastify never calls external APIs** and **never reads JSON files on HTTP requests**.
- **Ingestion runs independently** via CLI scripts (`npm run scrape:isro`, `npm run fetch:*`) or scheduled GitHub Actions workflows staggered 1 hour apart.
- **At server startup**, `buildApp()` initializes all 7 services in parallel with `Promise.all()`, loads prepared JSON datasets (and merges any overrides) into memory, and computes SHA-256 dataset hashes for ETags.
- If a dataset file is missing at startup, that endpoint gracefully returns `503 Service Unavailable` without blocking the rest of the API.

```mermaid
flowchart LR
  subgraph Ingestion["Offline / Scheduled Ingestion"]
    GHA["GitHub Actions (staggered 1h apart)"] --> CLIs["CLI Scripts (src/jobs/*.cli.ts)"]
    Manual["Manual npm scripts"] --> CLIs
    CLIs --> Runner["cli-runner.ts + HttpClient"]
    Runner --> Sources["ISRO / NASA / NOAA / IMO / ESA"]
    Sources --> Parsers["Scrapers, Parsers & Normalizers (src/scrapers/)"]
    Parsers --> Validate["Zod Validation & Guardrails"]
    Validate --> Atomic["writeJsonAtomic() (src/utils/fs.ts)"]
  end

  subgraph Storage["JSON Data Layer (backend/data/)"]
    Atomic --> Processed["data/processed/*.json"]
    Atomic --> Report["data/raw/isro-ingestion-report.json"]
    Curated["Curated base JSON (solar-system-*, telescopes.json)"]
    Overrides["data/overrides/*.json"]
  end

  subgraph Runtime["Fastify Runtime"]
    Startup["buildApp() -> Promise.all(services.initialize())"]
    Processed --> Startup
    Curated --> Startup
    Overrides --> Startup
    Startup --> Memory["In-Memory Caches + SHA-256 Hashes"]
    Client["Frontend / curl"] -->|"GET /api/*"| API["Routes -> Controllers -> Services"]
    API --> Memory
  end
```

---

## 3. Automated Workflows & Ingestion Pipelines

### GitHub Actions Schedules

| Workflow | Script | Schedule (UTC / IST) | Output File(s) |
|---|---|---|---|
| [`.github/workflows/fetch-asteroids.yml`](../.github/workflows/fetch-asteroids.yml) | `npm run fetch:asteroids` | Daily `00:15 UTC` / `05:45 IST` | `data/processed/asteroids-report.json` |
| [`.github/workflows/fetch-geomagnetic-storms.yml`](../.github/workflows/fetch-geomagnetic-storms.yml) | `npm run fetch:geomagnetic-storms` | Daily `01:15 UTC` / `06:45 IST` | `data/processed/geomagnetic-storms.json` |
| [`.github/workflows/scrape-isro.yml`](../.github/workflows/scrape-isro.yml) | `npm run scrape:isro` + `validate:isro` | Weekly Sunday `02:15 UTC` / `07:45 IST` | `data/processed/isro-missions.json`, `data/raw/isro-ingestion-report.json` |

Manual ingestion scripts (`fetch:launches`, `fetch:telescope-images`, `fetch:meteor-showers`, `fetch:eclipses`, `fetch:debris-stats`) follow the same fetch → parse → Zod validate → atomic write pattern.

### ISRO Spacecraft Scraping Flow

Entrypoint: [`src/jobs/scrape-isro.cli.ts`](src/jobs/scrape-isro.cli.ts)

```mermaid
flowchart TD
  Start["npm run scrape:isro"] --> Config["loadConfig() (src/config/env.ts)"]
  Config --> Job["runIsroScrapeJob() (src/jobs/scrape-isro.job.ts)"]
  Job --> Prev["Load previous isro-missions.json if present"]
  Job --> FetchList["HttpClient.getText(SpacecraftMissions.html)"]
  FetchList --> ParseList["parseSpacecraftListing() (isro-listing.parser.ts)"]
  ParseList --> Dedupe["Deduplicate detail URLs"]
  Dedupe --> Pool["mapWithConcurrency(3) + rateLimitMs(500ms) + retries"]
  Pool --> FetchDetail["HttpClient.getText(detailUrl)"]
  FetchDetail -->|Success| ParseDetail["parseSpacecraftDetail() (isro-detail.parser.ts)"]
  FetchDetail -->|Failure| FailedList["Record in failedUrls[] (continue others)"]
  ParseDetail --> MergeRows["normalizeSpacecraftMission() (mission.normalizer.ts)"]
  FailedList --> MergeRows
  MergeRows --> Threshold{"Detail failure rate <= 20%?"}
  Threshold -->|No| Abort["Abort & preserve previous isro-missions.json"]
  Threshold -->|Yes| Validate["validateMissionsDataset() (mission.validator.ts)"]
  Validate -->|Fail| Abort
  Validate -->|Pass| CheckOverrides["Verify mergeMissionOverrides() passes Zod"]
  CheckOverrides --> Save["saveScrapedDataset({ skipValidation: true }) -> writeJsonAtomic()"]
  Save --> SaveReport["writeJsonAtomic() -> isro-ingestion-report.json"]
  Abort --> SaveReport
```

### Key Safeguards
- **URL Discovery & Deduplication:** `parseSpacecraftListing()` extracts detail links strictly from the `Satellite` column and resolves relative URLs via `resolveUrl()`. `IsroScraper` fetches each unique detail URL once and maps it to all matching rows.
- **Shared Spec Key Patterns:** `ISRO_SPEC_PATTERNS` in `mission.normalizer.ts` is the single source of truth used by both `isro-detail.parser.ts` (extraction) and `mission.normalizer.ts` (stripping duplicates from `specifications`).
- **Resilient HTTP:** `HttpClient` enforces `timeoutMs`, serialized `rateLimitMs` across concurrent workers, and exponential-backoff retries on transient `408`/`425`/`429`/`5xx`/network errors.
- **Change-Only Atomic Writes:** `runFetchAndSaveJob()` (`src/jobs/fetch-job.utils.ts`) compares parsed output (ignoring `fetchedAt`) via `isDeepStrictEqual`, so files are only rewritten when meaningful content changes. `writeJsonAtomic()` writes to a same-directory temp file, fsyncs, and renames atomically.

---

## 4. Startup & API Request Lifecycle

Entrypoint: [`src/server.ts`](src/server.ts) → [`src/app.ts`](src/app.ts)

```mermaid
sequenceDiagram
  participant Client as Client / Frontend
  participant App as app.ts (Fastify + Error Handler)
  participant Routes as routes/*.ts
  participant Ctrl as controllers/*.controller.ts
  participant Http as utils/http.ts (sendWithEtag)
  participant Svc as services/*.service.ts

  Note over App,Svc: Startup (runs once in parallel)
  App->>Svc: Promise.all(services.initialize())
  Svc-->>App: In-memory datasets + SHA-256 hashes ready

  Note over Client,Svc: Per-Request (zero disk I/O, zero external calls)
  Client->>App: GET /api/missions?search=aditya&page=1&limit=20
  App->>Routes: Match route under /api
  Routes->>Ctrl: Handler
  Ctrl->>Ctrl: Validate query/params with Zod
  Ctrl->>Svc: computeEtag(query)
  Svc-->>Ctrl: ETag hash
  Ctrl->>Http: sendWithEtag(request, reply, { etag, cacheControl, getBody })
  alt If-None-Match matches ETag
    Http-->>Client: 304 Not Modified (ETag + Cache-Control)
  else Cache miss or no If-None-Match
    Http->>Svc: getBody() (passes precomputed etag)
    Svc-->>Http: Filtered / shaped JSON response
    Http-->>Client: 200 OK (JSON + ETag + Cache-Control)
  end
```

*(For `:id` routes on `solar-system` and `telescopes`, the controller looks up the item first so unknown IDs return `404` before checking `If-None-Match`.)*

---

## 5. Module & File Map

| Layer | Files | Responsibility |
|---|---|---|
| **Entrypoint & App** | `src/server.ts`, `src/app.ts` | Loads config, initializes all 7 services in parallel, registers global `404`/error handlers, mounts routes, handles `SIGINT`/`SIGTERM`. |
| **Config** | `src/config/env.ts`, `src/config/sources.ts`, `src/config/index.ts` | Loads `.env` via `process.loadEnvFile()`, validates env vars (including optional `NASA_API_KEY`), centralizes external source URLs. |
| **Routes** | `src/routes/index.ts`, `health.ts`, `missions.ts`, `launches.ts`, `asteroids.ts`, `space-events.ts`, `solar-system.ts`, `telescopes.ts`, `debris.ts` | Registers `/health` and all `/api/*` endpoints. |
| **Controllers** | `src/controllers/health.controller.ts`, `missions.controller.ts`, `launches.controller.ts`, `asteroids.controller.ts`, `space-events.controller.ts`, `solar-system.controller.ts`, `telescopes.controller.ts`, `debris.controller.ts` | Validates queries/params with Zod and delegates ETag/`Cache-Control`/`304` responses to `sendWithEtag()`. |
| **Services** | `src/services/missions.service.ts`, `launches.service.ts`, `asteroids.service.ts`, `space-events.service.ts`, `solar-system.service.ts`, `telescopes.service.ts`, `debris.service.ts` | In-memory caches, query filtering/pagination, dynamic `stale` (`asteroids`, `geomagnetic-storm`) and `operatingYears` (`telescopes`), and ETag hashing. |
| **Repositories** | `src/repositories/missions.repository.ts` | `MissionsRepository` interface, `DatasetNotFoundError`, and `JsonMissionsRepository` (`isro-missions.json` + `mission-overrides.json` + ingestion report). |
| **Jobs (Shared)** | `src/jobs/cli-runner.ts`, `src/jobs/fetch-job.utils.ts` | Shared `HttpClient` factory honoring `config.scraper.*`, CLI error wrapper, and key-order-safe fetch/compare/atomic-write pipeline. |
| **Jobs & CLIs** | `scrape-isro.{cli,job}.ts`, `validate-isro.cli.ts`, `fetch-launches.{cli,job}.ts`, `fetch-asteroids.{cli,job}.ts`, `fetch-space-events.job.ts`, `fetch-geomagnetic-storms.cli.ts`, `fetch-meteor-showers.cli.ts`, `fetch-eclipses.cli.ts`, `fetch-telescope-images.{cli,job}.ts`, `fetch-debris-stats.{cli,job}.ts` | Orchestrate offline scraping/API fetching, validation, override verification, and atomic JSON writes. |
| **Scrapers & Parsers** | `http-client.ts`, `isro.scraper.ts`, `isro-listing.parser.ts`, `isro-detail.parser.ts`, `mission.normalizer.ts`, `override-merger.ts`, `isro-launches.parser.ts`, `nasa-asteroids.parser.ts`, `noaa-geomagnetic.parser.ts`, `imo-meteor-showers.parser.ts`, `nasa-eclipses.parser.ts`, `nasa-images.parser.ts`, `esa-debris.parser.ts` | Rate-limited HTTP fetching, Cheerio HTML / text / JSON parsing, field normalization, copyright filtering, and override merging. |
| **Schemas** | `common.ts`, `api.types.ts`, `mission.{schema,types,validator}.ts`, `missions-query.schema.ts`, `launch.schema.ts`, `asteroid.schema.ts`, `space-events.schema.ts`, `solar-system.schema.ts`, `telescope.schema.ts`, `debris.schema.ts` | Shared Zod helpers (`createSlugSchema`, `createIsoDateSchema`, `optionalTrimmedString`, `optionalYear`, `formatZodIssues`), dataset schemas, query validators, and integrity guardrails. |
| **Utilities** | `utils/http.ts`, `utils/date.ts`, `utils/fs.ts`, `utils/text.ts`, `utils/url.ts`, `utils/async.ts`, `utils/errors.ts` | Hashing/ETag/304 responses, UTC date parsing & validation, atomic writes, whitespace cleanup & `slugify()`, URL resolution, bounded concurrency, and `AppError` subclasses. |
