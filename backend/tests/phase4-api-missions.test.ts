import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { JsonMissionsRepository } from '../src/repositories/missions.repository';
import { MissionsService } from '../src/services/missions.service';
import type {
  IsroMissionsDataset,
  SpacecraftMission,
} from '../src/schemas/mission.types';

function makeMission(
  id: string,
  name: string,
  overrides: Partial<SpacecraftMission> = {}
): SpacecraftMission {
  return {
    id,
    name,
    category: 'Earth Observation',
    description: `${name} description`,
    launchDate: '2020-01-15',
    launchDateRaw: '15-01-2020',
    launchYear: 2020,
    launchVehicle: 'PSLV-C50',
    launchLocation: 'SDSC SHAR',
    missionLife: '5 years',
    missionStatus: 'Operational',
    launchMass: '1000 kg',
    launchMassKg: 1000,
    powerWatts: 1000,
    payloads: ['Optical Camera'],
    orbit: { summary: '500 km', type: 'LEO', inclination: '97 deg' },
    images: [],
    specifications: {},
    sourceUrl: `https://www.isro.gov.in/${id}.html`,
    listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
    ...overrides,
  };
}

async function createSeededTempApp() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-p4-'));
  const repository = new JsonMissionsRepository({
    rawDir: path.join(rootDir, 'raw'),
    processedDir: path.join(rootDir, 'processed'),
    overridesDir: path.join(rootDir, 'overrides'),
  });

  const dataset: IsroMissionsDataset = {
    source: 'isro-spacecraft-missions',
    fetchedAt: '2026-12-03T19:44:38.921Z',
    totalRecords: 5,
    missions: [
      makeMission('bhaskara-1', 'Bhaskara-1', {
        category: 'Earth Observation',
        launchDate: '1979-06-07',
        launchYear: 1979,
        missionStatus: 'Not Operational',
      }),
      makeMission('chandrayaan-2', 'Chandrayaan-2', {
        category: 'Space Science Missions',
        launchDate: '2019-07-22',
        launchYear: 2019,
        missionStatus: 'Operational (Orbiter)',
      }),
      makeMission('chandrayaan-3', 'Chandrayaan-3', {
        category: 'Space Science Missions',
        launchDate: '2023-07-14',
        launchYear: 2023,
        missionStatus: 'Not Operational',
      }),
      makeMission('aditya-l1', 'Aditya-L1', {
        category: 'Space Science Missions',
        launchDate: '2023-09-02',
        launchYear: 2023,
        missionStatus: 'Operational',
      }),
      makeMission('gsat-7a', 'GSAT-7A', {
        category: 'Communication Satellites',
        launchDate: '2018-12-19',
        launchYear: 2018,
        missionStatus: 'Operational',
      }),
    ],
  };

  await repository.saveScrapedDataset(dataset);
  const service = new MissionsService(repository);
  const getDatasetSpy = jest.spyOn(repository, 'getDataset');

  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATA_DIR: rootDir,
  });

  const app = await buildApp({
    config,
    logger: false,
    missionsService: service,
  });

  return { rootDir, app, getDatasetSpy };
}

describe('Phase 4: GET /api/missions', () => {
  it('supports pagination and returns consistent envelope and caching headers', async () => {
    const { rootDir, app, getDatasetSpy } = await createSeededTempApp();
    try {
      const res1 = await app.inject({
        method: 'GET',
        url: '/api/missions?page=1&limit=2',
      });

      expect(res1.statusCode).toBe(200);
      expect(res1.headers['cache-control']).toBe(
        'public, max-age=300, stale-while-revalidate=600'
      );
      expect(res1.headers['etag']).toBeDefined();

      const body1 = res1.json();
      expect(body1.meta).toEqual({
        total: 5,
        page: 1,
        limit: 2,
        totalPages: 3,
        lastUpdated: '2026-12-03T19:44:38.921Z',
      });
      expect(body1.data.map((m: { id: string }) => m.id)).toEqual([
        'bhaskara-1',
        'chandrayaan-2',
      ]);

      // Conditional GET returns 304 Not Modified
      const res304 = await app.inject({
        method: 'GET',
        url: '/api/missions?page=1&limit=2',
        headers: {
          'if-none-match': String(res1.headers['etag']),
        },
      });
      expect(res304.statusCode).toBe(304);
      expect(res304.body).toBe('');

      // Repository was only read once during startup initialization
      expect(getDatasetSpy).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });

  it('supports search, category, launchYear, and status filters', async () => {
    const { rootDir, app } = await createSeededTempApp();
    try {
      const searchRes = await app.inject({
        method: 'GET',
        url: '/api/missions?search=chandrayaan',
      });
      expect(searchRes.statusCode).toBe(200);
      expect(searchRes.json().data.map((m: { id: string }) => m.id)).toEqual([
        'chandrayaan-2',
        'chandrayaan-3',
      ]);

      const combinedRes = await app.inject({
        method: 'GET',
        url: '/api/missions?category=space%20science%20missions&launchYear=2023&status=operational',
      });
      expect(combinedRes.statusCode).toBe(200);
      expect(combinedRes.json().meta.total).toBe(1);
      expect(combinedRes.json().data[0]?.id).toBe('aditya-l1');
    } finally {
      await app.close();
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });

  it('validates query parameters and returns 400 on invalid inputs', async () => {
    const { rootDir, app } = await createSeededTempApp();
    try {
      const badPage = await app.inject({
        method: 'GET',
        url: '/api/missions?page=0',
      });
      expect(badPage.statusCode).toBe(400);
      expect(badPage.json().error.code).toBe('VALIDATION_ERROR');

      const badLimit = await app.inject({
        method: 'GET',
        url: '/api/missions?limit=500',
      });
      expect(badLimit.statusCode).toBe(400);

      const unknownKey = await app.inject({
        method: 'GET',
        url: '/api/missions?unexpected=true',
      });
      expect(unknownKey.statusCode).toBe(400);
    } finally {
      await app.close();
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });

  it('returns 503 when dataset is not yet ingested', async () => {
    const rootDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'anantam-p4-empty-')
    );
    const config = loadConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATA_DIR: rootDir,
    });
    const app = await buildApp({ config, logger: false });

    try {
      const res = await app.inject({ method: 'GET', url: '/api/missions' });
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe('DATASET_UNAVAILABLE');
    } finally {
      await app.close();
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });
});
