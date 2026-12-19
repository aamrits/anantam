import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { runFetchDebrisStatsJob } from '../src/jobs/fetch-debris-stats.job';
import {
  parseApproximateCount,
  parseEsaDebrisStats,
  parseEsaUpdateDate,
  parseReferenceEpoch,
} from '../src/scrapers/esa-debris.parser';

const FIXTURE_PATH = path.join(
  __dirname,
  'fixtures',
  'esa-discos-statistics.html'
);

describe('ESA Space Debris Stats Parser, Safe Job & API', () => {
  it('parses approximate counts, update dates, and MASTER reference epochs', () => {
    expect(parseApproximateCount('About 47620')).toBe(47620);
    expect(parseApproximateCount('More than 17,600 tonnes')).toBe(17600);
    expect(parseApproximateCount('1.5 million')).toBe(1_500_000);
    expect(parseApproximateCount('230 million')).toBe(230_000_000);
    expect(parseEsaUpdateDate('Last update: 17 November 2026')).toBe(
      '2026-11-17'
    );
    expect(parseReferenceEpoch('MASTER-8, reference population 02/2026')).toBe(
      '2026-02'
    );
  });

  it('parses the saved ESA DISCOSweb HTML fixture accurately', async () => {
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');
    const dataset = parseEsaDebrisStats(html, '2026-12-19T00:00:00.000Z');

    expect(dataset).toEqual({
      schemaVersion: 1,
      asOf: '2026-11-17',
      source: 'ESA Space Debris Office, Space Environment Statistics',
      sourceUrl: 'https://sdup.esoc.esa.int/discosweb/statistics/',
      reportUrl: 'https://www.esa.int/articles/esa-space-environment-report-2026',
      fetchedAt: '2026-12-19T00:00:00.000Z',
      tracked: 47620,
      stillInSpace: 19770,
      functioning: 15700,
      totalMassTonnes: 17600,
      estimated: {
        over10cm: 68450,
        from1to10cm: 1_500_000,
        from1mmTo1cm: 230_000_000,
        referenceEpoch: '2026-02',
      },
    });
  });

  it('skips unchanged rewrites and preserves previous debris-stats.json on failure', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-deb-'));
    const processedDir = path.join(tmpDir, 'processed');
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');

    try {
      const first = await runFetchDebrisStatsJob({
        processedDir,
        fetchHtml: async () => html,
        now: () => new Date('2026-12-19T00:00:00.000Z'),
      });
      expect(first.changed).toBe(true);

      const second = await runFetchDebrisStatsJob({
        processedDir,
        fetchHtml: async () => html,
        now: () => new Date('2026-12-19T01:00:00.000Z'),
      });
      expect(second.changed).toBe(false);

      const filePath = path.join(processedDir, 'debris-stats.json');
      const beforeFail = await fs.readFile(filePath, 'utf8');

      await expect(
        runFetchDebrisStatsJob({
          processedDir,
          fetchHtml: async () => '<html><body>broken page</body></html>',
        })
      ).rejects.toThrow();

      const afterFail = await fs.readFile(filePath, 'utf8');
      expect(afterFail).toBe(beforeFail);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/debris/stats offline with ETag, 304, Cache-Control, and 503 fallback', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-dapi-'));
    const processedDir = path.join(tmpDir, 'processed');
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');

    try {
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });

      const emptyApp = await buildApp({ config, logger: false });
      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/debris/stats',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      await runFetchDebrisStatsJob({
        processedDir,
        fetchHtml: async () => html,
        now: () => new Date('2026-12-19T00:00:00.000Z'),
      });

      const app = await buildApp({ config, logger: false });
      const res = await app.inject({
        method: 'GET',
        url: '/api/debris/stats',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe(
        'public, s-maxage=86400, stale-while-revalidate=604800'
      );
      expect(res.headers['etag']).toBeDefined();
      expect(res.json()).toMatchObject({
        tracked: 47620,
        stillInSpace: 19770,
        functioning: 15700,
        totalMassTonnes: 17600,
      });

      const res304 = await app.inject({
        method: 'GET',
        url: '/api/debris/stats',
        headers: { 'if-none-match': String(res.headers['etag']) },
      });
      expect(res304.statusCode).toBe(304);
      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
