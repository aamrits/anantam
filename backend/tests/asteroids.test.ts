import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { runFetchAsteroidsJob } from '../src/jobs/fetch-asteroids.job';
import {
  buildAsteroidsReport,
  cleanAsteroidName,
} from '../src/scrapers/nasa-asteroids.parser';
import { AsteroidsService } from '../src/services/asteroids.service';

const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'nasa-neows-feed.json');

describe('NASA NeoWs Asteroids Parser, Safe Job & API', () => {
  it('parses fixture, computes summary/averages/vsMoon, and sorts closest first', async () => {
    const rawFeed = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    const report = buildAsteroidsReport(
      rawFeed,
      '2026-12-06',
      '2026-12-06T00:15:00.000Z'
    );

    expect(cleanAsteroidName('(2024 AB1)')).toBe('2024 AB1');
    expect(cleanAsteroidName('99942 Apophis (2004 MN4)')).toBe(
      '99942 Apophis (2004 MN4)'
    );

    expect(report.summary).toEqual({
      count: 3,
      hazardousCount: 2,
      closerThanMoonCount: 1,
      closest: { name: '2026 AB1', distanceLunar: 0.99 },
    });

    // Sorted closest first: 0.99 -> 1.0 -> 12.35
    expect(report.asteroids).toEqual([
      {
        name: '2026 AB1',
        diameterM: 15.1,
        distanceLunar: 0.99,
        hazardous: true,
        vsMoon: 'closer',
      },
      {
        name: '2026 ZZ9',
        diameterM: 150.4,
        distanceLunar: 1,
        hazardous: false,
        vsMoon: 'farther',
      },
      {
        name: '99942 Apophis (2004 MN4)',
        diameterM: 340,
        distanceLunar: 12.35,
        hazardous: true,
        vsMoon: 'farther',
      },
    ]);
  });

  it('handles an empty day with count 0 and closest null', () => {
    const report = buildAsteroidsReport(
      { element_count: 0, near_earth_objects: {} },
      '2026-12-06',
      '2026-12-06T00:15:00.000Z'
    );

    expect(report.summary).toEqual({
      count: 0,
      hazardousCount: 0,
      closerThanMoonCount: 0,
      closest: null,
    });
    expect(report.asteroids).toEqual([]);
  });

  it('does not overwrite existing asteroids-report.json when NASA response is malformed', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-ast-'));
    const processedDir = path.join(tmpDir, 'processed');
    const rawFeed = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));

    try {
      await runFetchAsteroidsJob({
        processedDir,
        apiKey: 'DEMO_KEY',
        now: () => new Date('2026-12-06T00:15:00.000Z'),
        fetchJson: async () => rawFeed,
      });

      const reportPath = path.join(processedDir, 'asteroids-report.json');
      const before = await fs.readFile(reportPath, 'utf8');

      await expect(
        runFetchAsteroidsJob({
          processedDir,
          apiKey: 'DEMO_KEY',
          now: () => new Date('2026-12-07T00:15:00.000Z'),
          fetchJson: async () => ({ unexpected: true }),
        })
      ).rejects.toThrow('Unexpected NASA NeoWs response shape');

      const after = await fs.readFile(reportPath, 'utf8');
      expect(after).toBe(before);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/asteroids offline with stale flag, ETag, 304, and 503 fallback', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-aapi-'));
    const processedDir = path.join(tmpDir, 'processed');
    const rawFeed = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));

    try {
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });

      // Missing report -> 503
      const emptyApp = await buildApp({ config, logger: false });
      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/asteroids',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      await runFetchAsteroidsJob({
        processedDir,
        apiKey: 'DEMO_KEY',
        now: () => new Date('2026-12-06T00:15:00.000Z'),
        fetchJson: async () => rawFeed,
      });

      // Same UTC day -> stale: false
      const freshService = new AsteroidsService(
        processedDir,
        () => new Date('2026-12-06T12:00:00.000Z')
      );
      const freshApp = await buildApp({
        config,
        logger: false,
        asteroidsService: freshService,
      });

      const res = await freshApp.inject({
        method: 'GET',
        url: '/api/asteroids',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe(
        'public, s-maxage=1800, stale-while-revalidate=86400'
      );
      expect(res.headers['etag']).toBeDefined();
      expect(res.json().stale).toBe(false);
      expect(res.json().summary.count).toBe(3);

      const res304 = await freshApp.inject({
        method: 'GET',
        url: '/api/asteroids',
        headers: { 'if-none-match': String(res.headers['etag']) },
      });
      expect(res304.statusCode).toBe(304);
      await freshApp.close();

      // Next UTC day -> stale: true
      const staleService = new AsteroidsService(
        processedDir,
        () => new Date('2026-12-07T00:01:00.000Z')
      );
      const staleApp = await buildApp({
        config,
        logger: false,
        asteroidsService: staleService,
      });
      const staleRes = await staleApp.inject({
        method: 'GET',
        url: '/api/asteroids',
      });
      expect(staleRes.statusCode).toBe(200);
      expect(staleRes.json().stale).toBe(true);
      await staleApp.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
