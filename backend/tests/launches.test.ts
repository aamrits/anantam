import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import {
  runFetchLaunchesJob,
  validateAndSaveLaunches,
} from '../src/jobs/fetch-launches.job';
import {
  applyLaunchOverrides,
  buildLaunchId,
  detectLaunchOutcome,
  parseLaunchesListingHtml,
  parseLaunchDate,
  splitPayloads,
  splitVehicleAndPayloadFromName,
} from '../src/scrapers/isro-launches.parser';

const FIXTURE_PATH = path.join(
  __dirname,
  'fixtures',
  'isro-launches-listing.html'
);
const LISTING_URL = 'https://www.isro.gov.in/LaunchMissions.html';

describe('ISRO Launches Parser, Safe Persistence & API', () => {
  it('parses "Sept 04, 2026", "Jan 05, 2026", and full month names', () => {
    expect(parseLaunchDate('Sept 04, 2026')).toEqual({
      isoDate: '2026-09-04',
      year: 2026,
    });
    expect(parseLaunchDate('Jan 05, 2026')).toEqual({
      isoDate: '2026-01-05',
      year: 2026,
    });
    expect(parseLaunchDate('September 4, 2026')).toEqual({
      isoDate: '2026-09-04',
      year: 2026,
    });
    expect(parseLaunchDate('TBD')).toBeNull();
  });

  it('matches all three failure remark spellings case-insensitively', () => {
    expect(detectLaunchOutcome('Mission Unsuccessful')).toEqual({
      outcome: 'failure',
      outcomeSource: 'isro-remark',
      remarks: 'Mission Unsuccessful',
    });
    expect(detectLaunchOutcome('Mission unsuccessful')).toEqual({
      outcome: 'failure',
      outcomeSource: 'isro-remark',
      remarks: 'Mission unsuccessful',
    });
    expect(detectLaunchOutcome('  Not accomplished  ')).toEqual({
      outcome: 'failure',
      outcomeSource: 'isro-remark',
      remarks: 'Not accomplished',
    });
    expect(detectLaunchOutcome('')).toEqual({
      outcome: 'success',
      outcomeSource: 'no-remark',
      remarks: null,
    });
  });

  it('splits multi-payload cells cleanly on commas, "&", "and", and line breaks', () => {
    expect(splitPayloads('SPADEX-A, SPADEX-B, POEM-4')).toEqual([
      'SPADEX-A',
      'SPADEX-B',
      'POEM-4',
    ]);
    expect(
      splitPayloads('Sat-1 & Sat-2\nand Sat-3, Sat-1\u00a0')
    ).toEqual(['Sat-1', 'Sat-2', 'Sat-3']);
    expect(splitPayloads('Chandrayaan-3')).toEqual(['Chandrayaan-3']);
  });

  it('builds stable IDs from vehicleCode + date without Sl No. and deduplicates collisions', () => {
    const seen = new Map<string, number>();
    expect(buildLaunchId('PSLV-C61', '2025-05-18', seen)).toEqual({
      id: 'pslv-c61-2025-05-18',
      duplicateOfBase: false,
    });
    expect(buildLaunchId('PSLV-C61', '2025-05-18', seen)).toEqual({
      id: 'pslv-c61-2025-05-18-2',
      duplicateOfBase: true,
    });

    expect(splitVehicleAndPayloadFromName('PSLV-C61/EOS-09 Mission')).toEqual({
      vehicleCode: 'PSLV-C61',
      namePayload: 'EOS-09',
    });
  });

  it('throws a clear error when an expected header is missing', () => {
    const badHtml = `<table><tr><th>Sl No</th><th>Name</th><th>Launch Date</th></tr><tr><td>1</td><td>PSLV-C61</td><td>May 18, 2025</td></tr></table>`;
    expect(() => parseLaunchesListingHtml(badHtml, LISTING_URL)).toThrow(
      'Missing required column header'
    );
  });

  it('parses the saved LaunchMissions.html fixture accurately and sorts descending', async () => {
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');
    const result = parseLaunchesListingHtml(html, LISTING_URL);

    expect(result.totalRows).toBe(107);
    expect(result.skippedRows).toBe(0);
    expect(result.launches).toHaveLength(107);

    const pslvC61 = result.launches.find(
      (l) => l.id === 'pslv-c61-2025-05-18'
    );
    expect(pslvC61?.outcome).toBe('failure');
    expect(pslvC61?.outcomeSource).toBe('isro-remark');

    const spadex = result.launches.find((l) => l.id === 'pslv-c60-2024-12-30');
    expect(spadex?.payloads).toEqual(['SPADEX-A', 'SPADEX-B', 'POEM-4']);

    // Sorted by launchDate descending
    expect(
      result.launches[0]!.launchDate >= result.launches[1]!.launchDate
    ).toBe(true);
  });

  it('applies overrides with outcomeSource="override" and warns on unmatched IDs', async () => {
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');
    const { launches } = parseLaunchesListingHtml(html, LISTING_URL);

    const { launches: merged, appliedCount, unmatchedOverrideIds } =
      applyLaunchOverrides(launches, {
        'pslv-c61-2025-05-18': {
          outcome: 'failure',
          note: 'Third stage anomaly confirmed',
        },
        'non-existent-id': {
          outcome: 'failure',
        },
      });

    expect(appliedCount).toBe(1);
    expect(unmatchedOverrideIds).toEqual(['non-existent-id']);

    const overridden = merged.find((l) => l.id === 'pslv-c61-2025-05-18');
    expect(overridden?.outcomeSource).toBe('override');
    expect(overridden?.note).toBe('Third stage anomaly confirmed');
  });

  it('blocks overwrite when new row count is lower and skips write when unchanged', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-l-'));
    const processedDir = path.join(tmpDir, 'processed');
    const overridesDir = path.join(tmpDir, 'overrides');
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');

    try {
      const firstRun = await runFetchLaunchesJob({
        listingUrl: LISTING_URL,
        processedDir,
        overridesDir,
        fetchHtml: async () => html,
        now: () => new Date('2026-12-06T00:00:00.000Z'),
      });
      expect(firstRun.summary.changed).toBe(true);

      // Second run with different fetchedAt but identical rows -> no file change
      const secondRun = await runFetchLaunchesJob({
        listingUrl: LISTING_URL,
        processedDir,
        overridesDir,
        fetchHtml: async () => html,
        now: () => new Date('2026-12-06T01:00:00.000Z'),
      });
      expect(secondRun.summary.changed).toBe(false);

      // Lower row count blocks overwrite
      const outputFile = path.join(processedDir, 'isro-launches.json');
      await expect(
        validateAndSaveLaunches({
          dataset: {
            source: 'isro-launch-missions',
            fetchedAt: '2026-12-06T02:00:00.000Z',
            totalRecords: 1,
            launches: [firstRun.dataset.launches[0]!],
          },
          totalRows: 1,
          skippedRows: 0,
          outputFilePath: outputFile,
        })
      ).rejects.toThrow('lower than previous count');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/launches from memory with filters, ETag, 304, and 503 fallback', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-lapi-'));
    const processedDir = path.join(tmpDir, 'processed');
    const overridesDir = path.join(tmpDir, 'overrides');
    const html = await fs.readFile(FIXTURE_PATH, 'utf8');

    try {
      // Missing file -> 503
      const emptyConfig = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });
      const emptyApp = await buildApp({ config: emptyConfig, logger: false });
      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/launches',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      // Seeded file -> 200, filters, Cache-Control, ETag, 304
      await runFetchLaunchesJob({
        listingUrl: LISTING_URL,
        processedDir,
        overridesDir,
        fetchHtml: async () => html,
      });

      const app = await buildApp({ config: emptyConfig, logger: false });
      const res = await app.inject({
        method: 'GET',
        url: '/api/launches?vehicle=PSLV&year=2025&outcome=failure',
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe(
        'public, s-maxage=3600, stale-while-revalidate=86400'
      );
      expect(res.headers['etag']).toBeDefined();

      const body = res.json();
      expect(body.totalRecords).toBe(1);
      expect(body.launches[0]?.id).toBe('pslv-c61-2025-05-18');

      const res304 = await app.inject({
        method: 'GET',
        url: '/api/launches?vehicle=PSLV&year=2025&outcome=failure',
        headers: {
          'if-none-match': String(res.headers['etag']),
        },
      });
      expect(res304.statusCode).toBe(304);
      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
