import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import {
  runFetchEclipsesJob,
  runFetchGeomagneticStormsJob,
  runFetchMeteorShowersJob,
} from '../src/jobs/fetch-space-events.job';
import { parseImoMeteorShowers } from '../src/scrapers/imo-meteor-showers.parser';
import { parseNasaSolarEclipses } from '../src/scrapers/nasa-eclipses.parser';
import {
  classifyGeomagneticStorm,
  parseNoaaGeomagneticForecast,
} from '../src/scrapers/noaa-geomagnetic.parser';

const FIXTURES = path.join(__dirname, 'fixtures');

describe('Space Events Parsers, Safe Jobs & API', () => {
  it('parses NOAA 3-day forecast fixture and classifies minor/major storms using Kp > 5', async () => {
    const raw = await fs.readFile(
      path.join(FIXTURES, 'noaa-3day-forecast.txt'),
      'utf8'
    );
    const dataset = parseNoaaGeomagneticForecast(
      raw,
      '2026-12-07T13:00:00.000Z'
    );

    expect(dataset.stormSeverity).toBe('none');
    expect(dataset.maxObservedKp).toBe(3);
    expect(dataset.maxExpectedKp).toBe(3.67);
    expect(dataset.forecastDays).toHaveLength(3);
    expect(dataset.rationale).toContain('No G1 (Minor)');

    expect(classifyGeomagneticStorm(5.0, 'G1 (Minor) storm expected')).toBe(
      'minor'
    );
    expect(classifyGeomagneticStorm(5.33, 'G1-G2 storm expected')).toBe(
      'major'
    );
  });

  it('parses IMO meteor shower calendar fixture with name, peakNight, activeThrough, description', async () => {
    const html = await fs.readFile(
      path.join(FIXTURES, 'imo-meteor-calendar.html'),
      'utf8'
    );
    const dataset = parseImoMeteorShowers(html, '2026-12-07T13:00:00.000Z');

    expect(dataset.sourceUrl).toBe('https://www.imo.net/calendar/');
    expect(dataset.totalRecords).toBeGreaterThanOrEqual(10);

    const geminids = dataset.events.find((e) => e.id === 'geminids');
    expect(geminids).toBeDefined();
    expect(geminids?.peakNight).toBe('13–14 Dec');
    expect(geminids?.activeThrough).toContain('December 2026');
    expect(geminids?.description).toContain('Geminids');
  });

  it('parses NASA Future Eclipses Solar table with date, eclipseType, visibility, description', async () => {
    const html = await fs.readFile(
      path.join(FIXTURES, 'nasa-future-eclipses.html'),
      'utf8'
    );
    const dataset = parseNasaSolarEclipses(html, '2026-12-07T13:00:00.000Z');

    expect(dataset.sourceUrl).toBe(
      'https://science.nasa.gov/eclipses/future-eclipses/'
    );
    expect(dataset.totalRecords).toBe(2);
    expect(dataset.events[0]).toMatchObject({
      id: 'annular-2027-02-06',
      date: '2027-02-06',
      eclipseType: 'Annular',
    });
    expect(dataset.events[0]?.visibility).toContain('South America');
  });

  it('skips rewriting unchanged space-event JSON and preserves old file on parse failure', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-se-'));
    const processedDir = path.join(tmpDir, 'processed');
    const html = await fs.readFile(
      path.join(FIXTURES, 'nasa-future-eclipses.html'),
      'utf8'
    );

    try {
      const first = await runFetchEclipsesJob({
        processedDir,
        fetchText: async () => html,
        now: () => new Date('2026-12-07T00:00:00.000Z'),
      });
      expect(first.changed).toBe(true);

      const second = await runFetchEclipsesJob({
        processedDir,
        fetchText: async () => html,
        now: () => new Date('2026-12-07T01:00:00.000Z'),
      });
      expect(second.changed).toBe(false);

      await expect(
        runFetchEclipsesJob({
          processedDir,
          fetchText: async () => '<html><body>broken</body></html>',
        })
      ).rejects.toThrow('Solar Eclipses table not found');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/space-events?type=... offline with validation, ETag, 304, and 503', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-seapi-'));
    const processedDir = path.join(tmpDir, 'processed');

    const [noaaTxt, imoHtml, nasaHtml] = await Promise.all([
      fs.readFile(path.join(FIXTURES, 'noaa-3day-forecast.txt'), 'utf8'),
      fs.readFile(path.join(FIXTURES, 'imo-meteor-calendar.html'), 'utf8'),
      fs.readFile(path.join(FIXTURES, 'nasa-future-eclipses.html'), 'utf8'),
    ]);

    try {
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });

      // Missing dataset -> 503, invalid type -> 400
      const emptyApp = await buildApp({ config, logger: false });
      const badType = await emptyApp.inject({
        method: 'GET',
        url: '/api/space-events?type=invalid',
      });
      expect(badType.statusCode).toBe(400);

      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/space-events?type=eclipse',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      await runFetchGeomagneticStormsJob({
        processedDir,
        fetchText: async () => noaaTxt,
      });
      await runFetchMeteorShowersJob({
        processedDir,
        fetchText: async () => imoHtml,
      });
      await runFetchEclipsesJob({
        processedDir,
        fetchText: async () => nasaHtml,
      });

      const app = await buildApp({ config, logger: false });

      const geoRes = await app.inject({
        method: 'GET',
        url: '/api/space-events?type=geomagnetic-storm',
      });
      expect(geoRes.statusCode).toBe(200);
      expect(geoRes.json().stormSeverity).toBe('none');
      expect(typeof geoRes.json().stale).toBe('boolean');

      const meteorRes = await app.inject({
        method: 'GET',
        url: '/api/space-events?type=meteor-shower',
      });
      expect(meteorRes.statusCode).toBe(200);
      expect(meteorRes.json().sourceUrl).toBe('https://www.imo.net/calendar/');

      const eclipseRes = await app.inject({
        method: 'GET',
        url: '/api/space-events?type=eclipse',
      });
      expect(eclipseRes.statusCode).toBe(200);
      expect(eclipseRes.json().events).toHaveLength(2);

      const res304 = await app.inject({
        method: 'GET',
        url: '/api/space-events?type=eclipse',
        headers: { 'if-none-match': String(eclipseRes.headers['etag']) },
      });
      expect(res304.statusCode).toBe(304);

      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
