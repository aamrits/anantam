# Project Anantam

Project: Anantam
Category: Space Science & Exploration
Primary Data Sources: ISRO, NASA and other relevant space-science APIs
Frontend: Next.js, TypeScript
Backend: Node.js (Express / Fastify)
Data Strategy: Structured JSON initially, database integration later

## Overview

Anantam is a space exploration and intelligence platform designed to bring together information about space missions, satellites, rockets, asteroids, natural events, and space exploration.
The application will primarily use publicly available information from ISRO and NASA, transforming scattered information into a structured, interactive, and easy-to-understand experience.
Instead of navigating multiple websites and reading individual mission reports, users should be able to explore the history of space exploration, understand ongoing developments, discover upcoming celestial events, and access meaningful statistics from a single platform.

---

## Planning

A few key planning steps to consider are listed below.
- Explore ISRO and NASA websites.
- Identify information sources and generate sample JSON structures.
- Define standardised TypeScript interfaces.
- Reusable scraping and parsing logic. Extract mission information from static pages.
- Normalise inconsistent information, validate extracted data, and handle missing or inconsistent fields.
- Create a manual JSON also in case I want to add more fields. Then merge the processed and manual JSON to create the final JSON structure.

Note: For sample JSON datasets, use ChatGPT. For scraper and parser development, use Claude.

#### Performance & Reliability

- Optimise API response times.
- Eliminate unnecessary external API calls.
- Resolve frontend rendering and hydration issues.
- Improve caching and data-refresh mechanisms.
- Test application behaviour under concurrent requests.
- Introduce monitoring and data-health checks.


---

## Features

Rule for every feature: external APIs and scraping are called **only by background jobs or by a script you run yourself**. Users only call our own endpoints, which read pre-built JSON.

Cron jobs run as scheduled GitHub Actions workflows. Their times are in UTC.


### 1. Launches and Satellites

**Endpoints**
- `GET /api/launches/`: all ISRO launches
- `GET /api/launches/satellites`: all ISRO satellites
- `GET /api/launches/rockets`: types of ISRO launch vehicles

**Where to fetch data**
- Launches: scrape [LaunchMissions.html](https://www.isro.gov.in/LaunchMissions.html) (107 rows). Steps:
  1. Parse dates (note "Sept 04, 2026").
  2. Split the vehicle code from the payload.
  3. Turn multi-payload cells into arrays (SPADEX-A, SPADEX-B, POEM-4).
  4. Build an `id` from vehicle code and date, not from Sl No.
  5. Failures are flagged three ways: "Mission Unsuccessful", "Mission unsuccessful" and "Not accomplished" (row 101, PSLV-C61). Match all three, case-insensitively. Then apply `overrides.json` for corrections, and store `outcomeSource` (`isro-remark`, `override` or `no-remark`).
  6. Review recent launches by hand. PSLV-C62 (Jan 2026) has a blank remark, but a failure was reported.
  7. Fail safely: keep the last good file if the row count drops.
- Satellites: scrape [SpacecraftMissions.html](https://www.isro.gov.in/SpacecraftMissions.html). Some rows have a blank status (for example EOS-05 and NVS-03), so use "unknown".
- Rockets: hand-curate JSON (ISRO's Launchers page has no dimensions or thrust).

**JSON structure (suggested)**
```json
{ "id": "pslv-c62-2026-01-12", "name": "PSLV-C62 / EOS-N1", "date": "2026-01-12",
  "vehicle": "PSLV", "payloads": ["EOS-N1"], "launchOutcome": "failure",
  "outcomeSource": "override", "sourceUrl": "https://www.isro.gov.in/LaunchMissions.html" }
```
- Satellite fields: `name`, `category`, `launchDate`, `launchVehicle`, `satelliteStatus`, `launchId`.
- Keep `launchOutcome` (success, failure, partial, unknown) separate from `satelliteStatus`. A blank remark is not proof of success.

**Hand-curated JSON?**
- Launches: No, apart from `overrides.json`
- Satellites: No
- Rockets: **Yes**

**Cron job?**
- Launches: **Yes**, weekly (`30 20 * * 0`, Sunday 20:30 UTC = Monday 2:00 AM IST)
- Satellites: **Yes**, weekly (`50 20 * * 0`, staggered from the launches job)
- Rockets: **No**

---

### 2. Space Telescopes

**Endpoints**
- `GET /api/telescopes`
- `GET /api/telescopes/:id` (includes `images[]`; there is no separate images endpoint)

**Where to fetch data**
- Telescope details: hand-curate JSON
- Images: [NASA Image and Video Library](https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf), through a one-off script that picks about 30 images

**JSON structure**
- Per telescope: `status` (operating, retired or planned), `agency`, `wavelength` (visible, infrared, X-ray), `launchDate` and `endDate` (derive "operating years" from these), `majorDiscoveries`, `sources`
- Per image: `width`, `height` (prevents layout shift), `altText`, `credit`, `nasaId`. Skip images marked as third-party copyrighted.
- In the list endpoint, return one `heroImage` per telescope.

**Hand-curated JSON?** **Yes**

**Cron job?** **No.** Re-run the image script by hand every 2 months for new pictures.

---

### 3. Asteroids

**Endpoint**
- `GET /api/asteroids` (today's asteroids only)

**Where to fetch data**
- API, NASA NeoWs (carries the "potentially hazardous" flag; one feed request covers at most 7 days)

**JSON structure**
```json
{ "date": "2026-12-05", "fetchedAt": "2026-12-05T00:20:00Z", "count": 12,
  "asteroids": [ { "name": "2026 AB", "diameterM": 85, "distanceLunar": 12.4, "hazardous": false } ] }
```
- Show only size, distance in lunar distances (compared with the Moon), and the hazardous flag.
- "Today" is the UTC day, so label it "Today (UTC)".

**Hand-curated JSON?** **No**

**Cron job?** **Yes**, daily (`15 0 * * *`, 00:15 UTC = 5:45 AM IST). Every 6 hours would be safer, because new objects are found constantly, but daily is your choice.

---

### 4. Solar System

**Endpoints**
- `GET /api/solar-system/bodies?type=planet`
- `GET /api/solar-system/bodies/:id`
- `GET /api/solar-system/facts`

**Where to fetch data**
- Hand-curate JSON from NASA's fact sheets:
  - [Planetary fact sheets index](https://nssdc.gsfc.nasa.gov/planetary/planetfact.html)
  - [Venus fact sheet](https://nssdc.gsfc.nasa.gov/planetary/factsheet/venusfact.html)
  - [Comparison table as Earth ratios](https://nssdc.gsfc.nasa.gov/planetary/factsheet/planet_table_ratio.html)
  - [Dwarf planets](https://science.nasa.gov/dwarf-planets/)

**JSON structure**
- Per body: `name`, `type` (star, planet, dwarf-planet, moon), order from the Sun, diameter (km), distance from the Sun (AU), orbital period, day length, gravity, average temperature, atmosphere, number of moons, a short summary, size relative to Earth
- Per fact: `bodyId`, `category`, `text`, `source`, so facts show on a body's page and in a general facts section
- Add `source` and `lastReviewed` throughout. Moon counts keep changing as new ones are found, so store an `asOf` date.

**Hand-curated JSON?** **Yes**

**Cron job?** **No.**

---

### 5. Space Events

**Endpoint**
- `GET /api/space-events?type=cme|geomagnetic-storm|meteor-shower|eclipse`

| Type | Where to fetch data | Hand-curated? | Cron job? |
|---|---|---|---|
| `cme` | NASA DONKI (CME and CMEAnalysis endpoints) | n/a | **Not yet**, implement later |
| `geomagnetic-storm` | NOAA 3-day forecast: [3-day forecast page](https://www.spaceweather.gov/products/3-day-forecast) | No | **Yes**, daily |
| `meteor-shower` | [IMO calendar](https://www.imo.net/calendar/) | **Yes** | **No**, update once a year |
| `eclipse` | [NASA future eclipses](https://science.nasa.gov/eclipses/future-eclipses/) | **Yes** | **No**, update once a year |

**Geomagnetic storm notes**
- Show the forecast's rationale section to explain whether a storm is minor or major.
- Parse the Kp forecast table. The year is only in the `:Issued:` line, so take it from there and handle the New Year rollover.
- "Next prominent aurora" is the first 3-hour window with Kp 5 or higher (G1 or above). If there is none, show "None forecast in the next 3 days" plus the storm chances.
- Place can only be a general region (high latitudes, reaching farther south as Kp rises), not a city. Aurora is rarely visible from India, so label it "global event".
- Run the job daily, shortly after the `Issued` time shown in the file (the sample was issued 22:05 UTC). Example: `20 23 * * *`.
```json
{ "issuedAt": "2026-12-04T22:05:00Z", "nextWindow": null, "maxKp": 4.67,
  "days": [ { "date": "2026-12-05", "maxKp": 4.67, "chance": { "minor": 35, "moderate": 20, "strong": 5 } } ] }
```

**CME notes (for later)**
- Show whether a CME is Earth-directed, with its speed and width, not a raw count. Do not claim that a bigger CME is more destructive.
- Before building, call the CME and CMEAnalysis endpoints once and look for an Earth-arrival field. If it isn't there, drop the idea.

**Event fields (suggested):** `id`, `type`, `title`, `startTime` (UTC), `description`, `severity` (G1-G5 for storms), `visibleFromIndia`, `source`, `sourceUrl`.

---

### 6. Space Debris

**Endpoints**
- `GET /api/debris/stats`
- `GET /api/debris/cleanup-missions`

**Where to fetch data**
- Stats: hand-curate JSON from ESA's [statistics page](https://sdup.esoc.esa.int/discosweb/statistics/) and the [ESA Space Environment Report](https://www.esa.int/articles/esa-space-environment-report-2026)
- Cleanup companies and missions: hand-curate JSON, with a source link for each (to be researched)

**JSON structure (stats)**
```json
{ "asOf": "2026-11-17", "source": "ESA Space Debris Office, Space Environment Statistics",
  "sourceUrl": "https://sdup.esoc.esa.int/discosweb/statistics/",
  "tracked": 47510, "stillInSpace": 19770, "functioning": 15700,
  "estimated": { "over10cm": 68450, "from1to10cm": 1500000, "from1mmTo1cm": 230000000, "referenceEpoch": "2026-02" } }
```
- Show "tracked" (47,510) and "estimated including untracked" (68,450) with clear labels. They answer different questions.

**Hand-curated JSON?** **Yes**

**Cron job?** **No.** The statistics page changes more often than yearly, so check it every month or two and update the JSON by hand with a new `asOf`.

---

### 7. Interesting Discoveries

**Endpoints**
- `GET /api/exoplanets/`
- `GET /api/exoplanets/:id`
- `GET /api/discoveries/`

**Where to fetch data**
- Exoplanets: NASA Exoplanet Archive, through its [TAP service](https://exoplanetarchive.ipac.caltech.edu/docs/TAP/usingTAP.html) (an API that returns JSON, not scraping).
  1. Don't mirror the catalogue: the archive has more than 6,000 confirmed planets and the count grows.
  2. Pick about 25 notable planets by hand (the nearest, the biggest, super-Earths, the first ever found). Fill their numbers with a one-off script: `.../TAP/sync?query=...&format=json`, on a single line with `+` for spaces.
  3. Check column names against the archive's column definitions first. The documentation's example doesn't match the mass column I expected.
  4. The docs state no rate limits, so never call it per user request.
  5. Types: use NASA's four (gas giant, Neptune-like, super-Earth, terrestrial). A super-Earth is 2 to 10 times Earth's mass but smaller than Neptune.
  6. Credit the archive, and check its acknowledgment request.
- Stories (diamond rain, super-Earths, black holes): hand-curate JSON.

**JSON structure**
- Exoplanet: `name`, `hostStar`, `discoveryYear`, `discoveryMethod`, `radiusEarth`, `massEarth`, `distanceLightYears` (the archive gives parsecs, so label your conversion), `type`, `asOf`
- Story: `title`, a 2-3 line summary in your own words, `category`, `sourceUrl`, `asOf`, `status` (`observed`, `lab-recreated`, `predicted`, `theory`)
- The `status` matters: SLAC's lab experiment recreated diamond rain, but it was not observed on Neptune or Uranus. Show a small label in the UI.
- If you show "6,000+ confirmed planets", store an `asOf` date.

**Hand-curated JSON?** **Yes**

**Cron job?** **No**, but run the npm script by hand once a month:
1. Add `"fetch:exoplanets": "node scripts/fetch-exoplanets.mjs"` to `package.json`.
2. Run `npm run fetch:exoplanets` on your computer.
3. Check the difference in the JSON file.
4. Commit and push to the backend GitHub repo. Vercel then redeploys with the new file.
5. Optional: a GitHub Actions workflow with `workflow_dispatch` runs the same script from the Actions tab.

---

### 8. Glossary

**Not defined yet in the sheet.** Suggestion:
- Endpoint: `GET /api/glossary`
- Source: hand-curate JSON, no cron
- Fields: `term`, `definition`, `relatedTopic`
- Start with terms used elsewhere in Anantam: lunar distance, Kp index, geomagnetic storm, CME, super-Earth, low Earth orbit, ZHR, hazardous asteroid

---

### Cron Summary

| Frequency | Jobs |
|---|---|
| Daily, GitHub Actions Cron job | Asteroids, geomagnetic storm forecast |
| Weekly, GitHub Actions Cron job | Launches, satellites |
| Manual, run npm script every month | Exoplanet values (npm script) |
| Manual, run npm script every 2 months | Telescope images script |
| Manual, run npm script once a year | Debris statistics check |
| Manual, run npm script once a year | Meteor showers, eclipses |
| Manual (create/edit JOSN) | Rockets, solar system, telescope details, cleanup missions, discovery stories, glossary |
| Later | CME |

Stagger the start times by several minutes (see Section 3).

---

## Section 2: Performance Playbook

- **Separate ingest from serve.** Jobs write `data/<name>.json` atomically, including `fetchedAt`, `source` and `schemaVersion`. The API loads these files into memory and never calls an external source during a user request.
- **Home aggregate.** Add `GET /api/home` so the dashboard loads with one request instead of many. Suggested contents: today's asteroid count, the geomagnetic outlook, the latest launch, and one fact.
- **Cache headers.** Use ETag, `Cache-Control` with `s-maxage` and `stale-while-revalidate`, and put a CDN in front. Set the TTL to match each refresh frequency above.
- **Keep the last good file on failure.** If ISRO or NASA goes down or returns broken data, you abort the update and keep serving yesterday's valid JSON instead of wiping out your database or showing a broken site and show "updated 2h ago" in the UI.
- **Atomic writes**: Writing new data to a temporary file first and then renaming it to the real file, so a crash or power loss mid-write never leaves a half-written, corrupted JSON file.
- **`outcomeSource` provenance**: Tracking where a piece of data came from (`isro-remark`, `override`, or `no-remark`) so anyone can audit what was scraped verbatim versus manually corrected.
- **`observed / lab-recreated / predicted` scientific accuracy**: Labeling space facts by their real evidence level (e.g., "diamond rain" on Neptune was `lab-recreated` on Earth and is `predicted` there, not directly `observed`), avoiding clickbait or misinformation.
- **`width/height` CLS prevention**: Saving `width` and `height` metadata for every image so the frontend can reserve the exact box size before the image downloads.
- **`s-maxage + stale-while-revalidate`**: CDN caching headers where `s-maxage` tells the CDN how long a response stays fresh at the edge, and `stale-while-revalidate` lets the CDN serve the slightly outdated cache instantly to the user while silently fetching a fresh copy in the background.
- **Zero-CLS images**: CLS (Cumulative Layout Shift) is a Google Core Web Vital that measures how much page content unexpectedly jumps around while loading. Use explicit width and height attributes (or CSS aspect-ratio), or Next.js `<Image src={...} width={...} height={...} />`, plus skeleton/blur placeholders while the image loads.

---

## Section 3: Additional Points

### Open items where the sheet differs from earlier advice
- **Upcoming launches have no source.** ISRO's pages list history only. Use [Launch Library 2](https://thespacedevs.com/llapi) filtered to ISRO (free limit 15 requests per hour), or hand-add entries. Run it daily, because dates slip.
- **No launch stats endpoint.** Add `GET /api/launches/stats` (success and failure counts by vehicle and year), precomputed from the same JSON.
- **Satellites route.** `/api/launches/satellites` would clash with `/api/launches/:id`. Consider `GET /api/satellites`, and link each satellite to its launch with `launchId`.
- **Asteroid description.** The sheet still says "Moon/Mars". You decided on the Moon only.
- **Geomagnetic forecast link.** The sheet uses `.../products/3-day-forecast`. The page I verified earlier was `.../products/3-day-geomagnetic-forecast`, so confirm which URL you want.
- **Space events endpoint.** One `type` parameter is fine. Keep a separate data file per type so refresh rates stay independent.
- **Cleanup missions** are marked "Explore more": research and add source links before building.

### Licensing and wording
- **ISRO:** acknowledge the source prominently, and check the image credits.
- **NASA:** [media is generally not copyrighted](https://www.nasa.gov/nasa-brand-center/images-and-media), but some images are third-party. Keep a `credit` field and do not imply endorsement.
- **IMO:** the credit line is "Source: International Meteor Organization (IMO) – www.imo.net". Ask IMO first before republishing its full calendar as a database or API. Use only the major showers or get permission.
- **ESA report:** the PDF allows copying only for personal, non-commercial use with credit. Ask ESA for permission before you publish or monetise, or use only a few headline figures with credit.
- **Exoplanet Archive:** credit it.
- **"Hazardous" is not "will hit Earth."** For impact probabilities, use JPL's Sentry API and label them as probabilities.
- **Add** "Not affiliated with ISRO, NASA or ESA" to the site.

### Safety and quality
- **Validate every ingest** with a schema and record-count check, so a silent upstream change fails loudly.
- **Keep API keys** in Vercel and GitHub secrets, never in the repo.
- **Protect the public API** with CORS limited to your frontend and rate limiting.
- **Scrape politely:** identify your User-Agent, and check ISRO's `robots.txt` (not checked yet).
- **Version the API** (`/api/v1/...`) and run lint and parser tests on every pull request.
- **Failed scheduled runs** email you by default, which is your free job monitoring.
