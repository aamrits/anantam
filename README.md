# Anantam

**Anantam** is a space exploration and intelligence platform powered by ISRO, NASA, NOAA, IMO, and ESA data.

## Project Structure

```text
anantam/
├── .github/workflows/   # Scheduled data ingestion workflows
├── frontend/            # Next.js, React, and TypeScript application (future phase)
└── backend/             # Independent Node.js, Fastify, and TypeScript API & scrapers
```

Each application manages its own `package.json` and dependencies independently (no root `package.json` or npm workspaces).

## Implemented Backend Endpoints

| Method & Endpoint | Feature | Query / Path Params |
|---|---|---|
| `GET /health` | Service Health Check | — |
| `GET /api/missions` | ISRO Spacecraft Missions | `search`, `category`, `launchYear`, `status`, `page`, `limit` |
| `GET /api/launches` | ISRO Vehicle Launches | `vehicle`, `year`, `outcome` |
| `GET /api/asteroids` | Daily Near-Earth Asteroids | — |
| `GET /api/space-events` | Space Events | `type` (`geomagnetic-storm` \| `meteor-shower` \| `eclipse`) |
| `GET /api/solar-system/bodies` | Solar System Bodies | `type` (`planet` \| `dwarf-planet` \| `moon`), `parentBodyId` |
| `GET /api/solar-system/bodies/:id` | Single Solar System Body | `:id` *(e.g. `earth`, `pluto`, `titan`)* |
| `GET /api/solar-system/facts` | Solar System Facts | `bodyId`, `category` |
| `GET /api/telescopes` | Space Telescopes (Hubble, James Webb, Roman) | `status`, `agency`, `wavelength` |
| `GET /api/telescopes/:id` | Single Space Telescope & Latest Images (max 25) | `:id` *(e.g. `hubble`, `james-webb`, `roman`)* |
| `GET /api/debris/stats` | ESA Space Debris Statistics | — |

## Quick Start (Backend)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

See [backend/README.md](./backend/README.md) for full endpoint documentation, CLI ingestion scripts, and deployment/data-sync guidance, and [backend/ARCHITECTURE.md](./backend/ARCHITECTURE.md) for architecture diagrams and module flow.
