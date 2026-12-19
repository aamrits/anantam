# Anantam Backend

Node.js, TypeScript, and Fastify backend for the **Anantam** space exploration and intelligence platform.

## Prerequisites

- Node.js `>= 20.12.0` (Node 22 LTS recommended)
- npm

## Setup

```bash
cd backend
cp .env.example .env
npm install
```

Optionally set `NASA_API_KEY` in `.env` before running `npm run fetch:asteroids` (if omitted, it falls back to `DEMO_KEY`, which is limited to ~30 req/hr and 50 req/day per IP). All fetch CLI scripts honor `SCRAPER_USER_AGENT`, `SCRAPER_TIMEOUT_MS`, `SCRAPER_MAX_RETRIES`, and `SCRAPER_RATE_LIMIT_MS` (except where a script explicitly sets per-host pacing).

## Available Scripts

- `npm run dev` — Start the Fastify development server with file watching.
- `npm run build` — Compile TypeScript into `dist/`.
- `npm start` — Run the compiled server from `dist/server.js`.
- `npm run typecheck` — Run strict TypeScript type checking (`tsc --noEmit`).
- `npm test` — Run the offline Jest test suite (uses saved fixtures and mocks).
- `npm run scrape:isro` — Scrape ISRO Spacecraft Missions (`data/processed/isro-missions.json`). Pass `-- --force` to allow a >10% record-count drop.
- `npm run validate:isro` — Validate `isro-missions.json`, `mission-overrides.json`, and merged output.
- `npm run fetch:launches` — Scrape ISRO Launch Missions (`data/processed/isro-launches.json`). Pass `-- --force` to allow a lower row count than the previous file.
- `npm run fetch:asteroids` — Fetch today's UTC NASA NeoWs asteroids (`data/processed/asteroids-report.json`; uses `NASA_API_KEY` or `DEMO_KEY`).
- `npm run fetch:geomagnetic-storms` — Fetch NOAA 3-day geomagnetic forecast (`data/processed/geomagnetic-storms.json`).
- `npm run fetch:meteor-showers` — Scrape IMO annual meteor shower calendar (`data/processed/meteor-showers.json`).
- `npm run fetch:eclipses` — Scrape NASA future solar eclipses (`data/processed/eclipses.json`).
- `npm run fetch:telescope-images` — Fetch latest non-copyrighted NASA images (max 25 per telescope) for Hubble, James Webb, and Roman (`data/processed/telescope-images.json`).
- `npm run fetch:debris-stats` — Scrape ESA DISCOSweb space debris statistics (`data/processed/debris-stats.json`).

## Architecture & Data Separation

See [ARCHITECTURE.md](./ARCHITECTURE.md) for full workflow diagrams and file-interlinking details.

- **Runtime Isolation:** Fastify loads prepared JSON datasets into memory on startup and never calls external APIs or reads files per HTTP request.
- **Generated vs. Manual Data:**
  - `data/processed/*.json` — Prepared/scraped datasets validated with Zod and written atomically. Never mutated by overrides.
  - Curated base datasets: `data/processed/solar-system-bodies.json`, `data/processed/solar-system-facts.json`, and `data/processed/telescopes.json`. `telescopes.json` is kept separate from `data/processed/telescope-images.json` (fetched images) so rerunning `npm run fetch:telescope-images` never modifies curated specs.
  - `data/overrides/mission-overrides.json`, `data/overrides/launch-overrides.json`, `data/overrides/solar-system-overrides.json`, `data/overrides/telescope-overrides.json` — Manual overrides merged at load time (`telescope-overrides.json` also supports `excludedNasaIds`).
  - `data/raw/isro-ingestion-report.json` — Execution summary and failed URL log from the latest ISRO spacecraft scraper run.

## API Endpoints

All `/api/*` endpoints support `ETag` (`304 Not Modified` on `If-None-Match`) and `Cache-Control` headers, and return `503` if their underlying JSON file has not been generated yet.

| Method & Endpoint | Feature | Query / Path Params |
|---|---|---|
| `GET /health` | Service Health Check | — |
| `GET /api/missions` | ISRO Spacecraft Missions | `search`, `category`, `launchYear`, `status`, `page`, `limit` |
| `GET /api/launches` | ISRO Vehicle Launches | `vehicle`, `year`, `outcome` (`success` \| `failure`) |
| `GET /api/asteroids` | Daily Near-Earth Asteroids | — |
| `GET /api/space-events` | Geomagnetic Storm Forecast | `type=geomagnetic-storm` *(required)* |
| `GET /api/space-events` | Meteor Shower Calendar | `type=meteor-shower` *(required)* |
| `GET /api/space-events` | Future Solar Eclipses | `type=eclipse` *(required)* |
| `GET /api/solar-system/bodies` | Solar System Bodies | `type` (`planet` \| `dwarf-planet` \| `moon`), `parentBodyId` |
| `GET /api/solar-system/bodies/:id` | Single Solar System Body | `:id` *(path param, e.g. `earth`, `pluto`, `titan`)* |
| `GET /api/solar-system/facts` | Solar System Facts | `bodyId`, `category` |
| `GET /api/telescopes` | Space Telescopes (Hubble, James Webb, Roman) | `status` (`operating` \| `retired` \| `planned`), `agency`, `wavelength` |
| `GET /api/telescopes/:id` | Single Space Telescope & Latest Images (max 25) | `:id` *(path param: `hubble`, `james-webb`, `roman`)* |
| `GET /api/debris/stats` | ESA Space Debris Statistics | — |

> **Note (`Cache-Control` & `stale`):** `/api/missions` uses `public, max-age=300, stale-while-revalidate=600`; `/api/launches` uses `public, s-maxage=3600, stale-while-revalidate=86400`; `/api/asteroids` and `/api/space-events?type=geomagnetic-storm` use `public, s-maxage=1800, stale-while-revalidate=86400`; `/api/space-events?type=meteor-shower|eclipse`, `/api/solar-system/*`, `/api/telescopes*`, and `/api/debris/stats` use `public, s-maxage=86400, stale-while-revalidate=604800`. `/api/asteroids` and `/api/space-events?type=geomagnetic-storm` also include a dynamically computed `stale` boolean comparing the dataset's UTC date against the current UTC date.

### `GET /api/telescopes` & `GET /api/telescopes/:id`
- Covers **Hubble**, **James Webb**, and **Nancy Grace Roman** space telescopes.
- `operatingYears` is derived dynamically from `launchDate` and `endDate` (or current UTC date while `operating`, `null` if `planned`).
- `GET /api/telescopes` returns summary fields plus `imageCount` and `featuredImage`; `GET /api/telescopes/:id` returns the full `images[]` array (max **25** per telescope) and `imagesFetchedAt`.
- Each image includes `nasaId`, `url` (prefers `~medium.jpg`), `width`, `height` (prevents CLS), `altText`, `credit`, and `dateCreated`. Third-party copyrighted items are filtered out.

## Data Refresh Schedule (Manual vs. GitHub Actions)

All automated GitHub Actions workflows run **1 hour apart** to avoid `git push` contention.

| Dataset / Endpoint | Script | Mode | Recommended Frequency | Workflow / Notes |
|---|---|---|---|---|
| `GET /api/asteroids` | `npm run fetch:asteroids` | **GitHub Actions** | Daily (`00:15 UTC` / `05:45 IST`) | [`.github/workflows/fetch-asteroids.yml`](../.github/workflows/fetch-asteroids.yml) |
| `GET /api/space-events?type=geomagnetic-storm` | `npm run fetch:geomagnetic-storms` | **GitHub Actions** | Daily (`01:15 UTC` / `06:45 IST`) | [`.github/workflows/fetch-geomagnetic-storms.yml`](../.github/workflows/fetch-geomagnetic-storms.yml) |
| `GET /api/missions` | `npm run scrape:isro` | **GitHub Actions** | Weekly Sunday (`02:15 UTC` / `07:45 IST`) | [`.github/workflows/scrape-isro.yml`](../.github/workflows/scrape-isro.yml) |
| `GET /api/launches` | `npm run fetch:launches` | **Manual** | Weekly / after new ISRO launch | No workflow yet; run locally and commit `isro-launches.json` |
| `GET /api/telescopes*` *(images)* | `npm run fetch:telescope-images` | **Manual** | Every **2 months** | No cron workflow; run locally and commit `telescope-images.json` |
| `GET /api/space-events?type=meteor-shower` | `npm run fetch:meteor-showers` | **Manual** | Once a year | No cron workflow; IMO updates annually |
| `GET /api/space-events?type=eclipse` | `npm run fetch:eclipses` | **Manual** | Once a year | No cron workflow; NASA updates periodically |
| `GET /api/debris/stats` | `npm run fetch:debris-stats` | **Manual** | Once a year | No cron workflow; run locally after ESA's annual Space Environment Report |
| `GET /api/solar-system/*` | — *(curated JSON)* | **Manual** | Rarely (review annually or when moon counts update) | Edit `solar-system-overrides.json` for updates |
| `GET /api/telescopes*` *(tech specs)* | — *(curated JSON)* | **Manual** | Rarely (status/discovery updates) | Edit `telescopes.json` or `telescope-overrides.json` |

## Deployment & Data Synchronization

Committing updated JSON files to GitHub **does not** automatically update an already-running backend process hosted elsewhere, because the backend loads datasets into memory at startup. Trigger a redeploy on `backend/data/processed/**` commits, or sync the JSON files and restart the Node.js process.
