import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { runFetchTelescopeImagesJob } from '../src/jobs/fetch-telescope-images.job';
import {
  isThirdPartyCopyrighted,
  parseNasaTelescopeImages,
} from '../src/scrapers/nasa-images.parser';
import {
  computeOperatingYears,
  TelescopesService,
} from '../src/services/telescopes.service';
import { writeJsonAtomic } from '../src/utils/fs';

const FIXTURE_PATH = path.join(
  __dirname,
  'fixtures',
  'nasa-images-search.json'
);

describe('Space Telescopes Parser, Safe Job & API', () => {
  it('filters third-party copyright, videos, and missing-dimension images, and picks medium rendition sorted newest-first', async () => {
    const raw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));

    expect(
      isThirdPartyCopyrighted({ description: 'Credit: NASA/ESA/STScI' })
    ).toBe(false);
    expect(
      isThirdPartyCopyrighted({ description: '© 2026 John Doe, all rights reserved' })
    ).toBe(true);
    expect(
      isThirdPartyCopyrighted({ secondary_creator: 'Third-party archive' })
    ).toBe(true);

    const images = parseNasaTelescopeImages(raw, { maxImages: 25 });
    expect(images).toHaveLength(2);
    expect(images[0]).toEqual({
      nasaId: 'IMG_NEW_01',
      url: 'https://images-assets.nasa.gov/image/IMG_NEW_01/IMG_NEW_01~medium.jpg',
      width: 1280,
      height: 853,
      altText: 'Spiral galaxy glowing blue and gold against deep space.',
      credit: 'NASA/ESA/STScI',
      dateCreated: '2026-11-10T12:00:00Z',
    });
    expect(images[1]).toMatchObject({
      nasaId: 'IMG_OLD_04',
      width: 640,
      height: 640,
      altText: 'Hubble Deep Field',
      credit: 'STScI (Hubble)',
    });
  });

  it('caps images strictly at maxImages (<= 25)', () => {
    const items = Array.from({ length: 30 }, (_, idx) => ({
      data: [
        {
          nasa_id: `TEST_${idx}`,
          title: `Image ${idx}`,
          center: 'GSFC',
          date_created: `2026-01-${String((idx % 28) + 1).padStart(2, '0')}T00:00:00Z`,
          media_type: 'image',
        },
      ],
      links: [
        {
          href: `https://images-assets.nasa.gov/image/TEST_${idx}/TEST_${idx}~medium.jpg`,
          render: 'image',
          width: 1024,
          height: 768,
        },
      ],
    }));

    const images = parseNasaTelescopeImages(
      { collection: { items } },
      { maxImages: 25 }
    );
    expect(images).toHaveLength(25);
  });

  it('derives operatingYears for operating, retired, and planned telescopes', () => {
    const now = new Date('2026-12-19T00:00:00.000Z');
    expect(computeOperatingYears('1990-04-24', null, 'operating', now)).toBe(
      36.7
    );
    expect(
      computeOperatingYears('2003-08-25', '2020-01-30', 'retired', now)
    ).toBe(16.4);
    expect(computeOperatingYears(null, null, 'planned', now)).toBeNull();
  });

  it('preserves previous telescope-images.json when all queries fail and skips unchanged rewrites', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-tel-'));
    const processedDir = path.join(tmpDir, 'processed');
    const overridesDir = path.join(tmpDir, 'overrides');
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    const realTelescopes = JSON.parse(
      await fs.readFile(
        path.join(__dirname, '../data/processed/telescopes.json'),
        'utf8'
      )
    );

    try {
      await writeJsonAtomic(
        path.join(processedDir, 'telescopes.json'),
        realTelescopes
      );
      await writeJsonAtomic(
        path.join(overridesDir, 'telescope-overrides.json'),
        { telescopes: {} }
      );

      const first = await runFetchTelescopeImagesJob({
        processedDir,
        overridesDir,
        maxImagesPerTelescope: 25,
        fetchJson: async () => fixtureRaw,
        now: () => new Date('2026-12-19T00:00:00.000Z'),
      });
      expect(first.summary.changed).toBe(true);
      expect(first.summary.countsByTelescope).toEqual({
        hubble: 2,
        'james-webb': 0,
        roman: 0,
      });

      const second = await runFetchTelescopeImagesJob({
        processedDir,
        overridesDir,
        maxImagesPerTelescope: 25,
        fetchJson: async () => fixtureRaw,
        now: () => new Date('2026-12-19T01:00:00.000Z'),
      });
      expect(second.summary.changed).toBe(false);

      const beforeFail = await fs.readFile(
        path.join(processedDir, 'telescope-images.json'),
        'utf8'
      );

      await expect(
        runFetchTelescopeImagesJob({
          processedDir,
          overridesDir,
          maxImagesPerTelescope: 25,
          fetchJson: async () => {
            throw new Error('NASA Images API unreachable');
          },
        })
      ).rejects.toThrow('All telescope image fetches failed');

      const afterFail = await fs.readFile(
        path.join(processedDir, 'telescope-images.json'),
        'utf8'
      );
      expect(afterFail).toBe(beforeFail);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/telescopes and GET /api/telescopes/:id offline with filters, ETag, 304, 404, and 503', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-tapi-'));
    const processedDir = path.join(tmpDir, 'processed');
    const overridesDir = path.join(tmpDir, 'overrides');
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    const realTelescopes = JSON.parse(
      await fs.readFile(
        path.join(__dirname, '../data/processed/telescopes.json'),
        'utf8'
      )
    );

    try {
      const config = loadConfig({
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
        DATA_DIR: tmpDir,
      });

      const emptyApp = await buildApp({ config, logger: false });
      const missingRes = await emptyApp.inject({
        method: 'GET',
        url: '/api/telescopes',
      });
      expect(missingRes.statusCode).toBe(503);
      await emptyApp.close();

      await writeJsonAtomic(
        path.join(processedDir, 'telescopes.json'),
        realTelescopes
      );
      await writeJsonAtomic(
        path.join(overridesDir, 'telescope-overrides.json'),
        {
          telescopes: {
            hubble: { excludedNasaIds: ['IMG_OLD_04'] },
          },
        }
      );

      await runFetchTelescopeImagesJob({
        processedDir,
        overridesDir,
        fetchJson: async () => fixtureRaw,
        now: () => new Date('2026-12-19T00:00:00.000Z'),
      });

      const service = new TelescopesService(
        { processedDir, overridesDir },
        () => new Date('2026-12-19T00:00:00.000Z')
      );
      const app = await buildApp({
        config,
        logger: false,
        telescopesService: service,
      });

      const listRes = await app.inject({
        method: 'GET',
        url: '/api/telescopes?agency=CSA',
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.headers['cache-control']).toBe(
        'public, s-maxage=86400, stale-while-revalidate=604800'
      );
      expect(listRes.json().totalRecords).toBe(1);
      expect(listRes.json().telescopes[0].id).toBe('james-webb');
      expect(listRes.json().telescopes[0].operatingYears).toBe(5);
      expect(listRes.json().telescopes[0].featuredImage).toBeNull();

      const hubbleRes = await app.inject({
        method: 'GET',
        url: '/api/telescopes/hubble',
      });
      expect(hubbleRes.statusCode).toBe(200);
      expect(hubbleRes.json().images).toHaveLength(1);
      expect(hubbleRes.json().images[0].nasaId).toBe('IMG_NEW_01');

      const res304 = await app.inject({
        method: 'GET',
        url: '/api/telescopes/hubble',
        headers: { 'if-none-match': String(hubbleRes.headers['etag']) },
      });
      expect(res304.statusCode).toBe(304);

      const notFoundRes = await app.inject({
        method: 'GET',
        url: '/api/telescopes/unknown-scope',
      });
      expect(notFoundRes.statusCode).toBe(404);

      await app.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
