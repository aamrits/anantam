import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import {
  solarSystemBodiesDatasetSchema,
  solarSystemFactsDatasetSchema,
} from '../src/schemas/solar-system.schema';
import { SolarSystemService } from '../src/services/solar-system.service';
import { writeJsonAtomic } from '../src/utils/fs';

describe('Solar System Bodies & Facts API', () => {
  it('validates the curated JSON datasets and serves planets, dwarf-planets, moons, and facts', async () => {
    const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
    const app = await buildApp({ config, logger: false });

    try {
      const planetsRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies?type=planet',
      });
      expect(planetsRes.statusCode).toBe(200);
      expect(planetsRes.headers['cache-control']).toBe(
        'public, s-maxage=86400, stale-while-revalidate=604800'
      );
      expect(planetsRes.headers['etag']).toBeDefined();
      const planetsBody = solarSystemBodiesDatasetSchema.parse(
        planetsRes.json()
      );
      expect(planetsBody.totalRecords).toBe(8);
      expect(planetsBody.bodies.map((b) => b.id)).toEqual([
        'mercury',
        'venus',
        'earth',
        'mars',
        'jupiter',
        'saturn',
        'uranus',
        'neptune',
      ]);

      const dwarfRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies?type=dwarf-planet',
      });
      expect(dwarfRes.statusCode).toBe(200);
      expect(dwarfRes.json().totalRecords).toBe(5);

      const saturnMoonsRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies?parentBodyId=saturn',
      });
      expect(saturnMoonsRes.statusCode).toBe(200);
      expect(saturnMoonsRes.json().bodies.map((b: { id: string }) => b.id)).toEqual([
        'titan',
        'enceladus',
      ]);

      const earthRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies/earth',
      });
      expect(earthRes.statusCode).toBe(200);
      expect(earthRes.json()).toMatchObject({
        id: 'earth',
        type: 'planet',
        orderFromSun: 3,
        diameterKm: 12756,
        distanceFromSunAu: 1,
        dayLengthEarthDays: 1,
        gravityMs2: 9.8,
        averageTempC: 15,
        sizeRelativeToEarth: 1,
      });

      const res304 = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies/earth',
        headers: { 'if-none-match': String(earthRes.headers['etag']) },
      });
      expect(res304.statusCode).toBe(304);

      const missingBody = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies/krypton',
      });
      expect(missingBody.statusCode).toBe(404);

      const factsRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/facts?bodyId=venus',
      });
      expect(factsRes.statusCode).toBe(200);
      const factsBody = solarSystemFactsDatasetSchema.parse(factsRes.json());
      expect(factsBody.totalRecords).toBe(2);
      expect(factsBody.facts.every((f) => f.bodyId === 'venus')).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('merges solar-system-overrides.json without modifying base data and returns 503 when missing', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-ss-'));
    const processedDir = path.join(tmpDir, 'processed');
    const overridesDir = path.join(tmpDir, 'overrides');

    try {
      const emptyConfig = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });
      const emptyApp = await buildApp({ config: emptyConfig, logger: false });
      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/solar-system/bodies',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      // Copy real bodies & facts into temp processedDir and apply an override
      const realBodies = JSON.parse(
        await fs.readFile(
          path.join(__dirname, '../data/processed/solar-system-bodies.json'),
          'utf8'
        )
      );
      const realFacts = JSON.parse(
        await fs.readFile(
          path.join(__dirname, '../data/processed/solar-system-facts.json'),
          'utf8'
        )
      );

      await writeJsonAtomic(
        path.join(processedDir, 'solar-system-bodies.json'),
        realBodies
      );
      await writeJsonAtomic(
        path.join(processedDir, 'solar-system-facts.json'),
        realFacts
      );
      await writeJsonAtomic(
        path.join(overridesDir, 'solar-system-overrides.json'),
        {
          bodies: {
            saturn: {
              moonsCount: 280,
              moonsCountAsOf: '2027-01-01',
            },
          },
        }
      );

      const service = new SolarSystemService({ processedDir, overridesDir });
      const app = await buildApp({
        config: emptyConfig,
        logger: false,
        solarSystemService: service,
      });

      const saturnRes = await app.inject({
        method: 'GET',
        url: '/api/solar-system/bodies/saturn',
      });
      expect(saturnRes.statusCode).toBe(200);
      expect(saturnRes.json().moonsCount).toBe(280);
      expect(saturnRes.json().moonsCountAsOf).toBe('2027-01-01');
      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
