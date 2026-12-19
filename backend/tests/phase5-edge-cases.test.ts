import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeDate,
  normalizeSpacecraftMission,
  parseMassKg,
  parsePowerWatts,
} from '../src/scrapers/mission.normalizer';
import { parseSpacecraftDetail } from '../src/scrapers/isro-detail.parser';
import { parseSpacecraftListing } from '../src/scrapers/isro-listing.parser';
import { writeJsonAtomic } from '../src/utils/fs';
import { resolveUrl } from '../src/utils/url';
import {
  missionOverridesMapSchema,
  spacecraftMissionSchema,
} from '../src/schemas/mission.schema';

describe('Phase 5: URL Resolution, Missing Fields, Edge Cases & Atomic Writes', () => {
  it('resolves relative URLs and rejects unsafe or non-HTTP links', () => {
    const base = 'https://www.isro.gov.in/SpacecraftMissions.html';

    expect(resolveUrl(base, 'Bhaskara_I.html')).toBe(
      'https://www.isro.gov.in/Bhaskara_I.html'
    );
    expect(resolveUrl(base, '/media_isro/img.webp')).toBe(
      'https://www.isro.gov.in/media_isro/img.webp'
    );
    expect(resolveUrl(base, '../archive/Sat.html')).toBe(
      'https://www.isro.gov.in/archive/Sat.html'
    );
    expect(resolveUrl(base, 'https://cdn.isro.gov.in/img.png')).toBe(
      'https://cdn.isro.gov.in/img.png'
    );

    expect(resolveUrl(base, '')).toBeNull();
    expect(resolveUrl(base, '#top')).toBeNull();
    expect(resolveUrl(base, 'javascript:void(0)')).toBeNull();
    expect(resolveUrl(base, 'mailto:info@isro.gov.in')).toBeNull();
    expect(resolveUrl(base, 'tel:+91123456')).toBeNull();
  });

  it('throws clear errors when listing HTML lacks a table or data rows', () => {
    expect(() =>
      parseSpacecraftListing(
        '<html><body><p>No table</p></body></html>',
        'https://www.isro.gov.in/SpacecraftMissions.html'
      )
    ).toThrow('No tables found');

    expect(() =>
      parseSpacecraftListing(
        '<html><body><table><tr><th>Satellite</th><th>Status</th></tr></table></body></html>',
        'https://www.isro.gov.in/SpacecraftMissions.html'
      )
    ).toThrow('contains no data rows');
  });

  it('handles detail pages with missing fields and inconsistent structures without inventing values', () => {
    const minimalHtml = `
      <html>
        <head><title>MinimalSat</title></head>
        <body>
          <div class="legacy-wrapper">
            <p>MinimalSat is a sparse legacy page.</p>
            <figure>
              <img src="/images/minimalsat.jpg" alt="MinimalSat model" />
              <figcaption>Credit: ISRO Archive</figcaption>
            </figure>
            <img src="/media_isro/image/icon/pdficons.gif" alt="pdf icon" />
          </div>
        </body>
      </html>
    `;

    const detail = parseSpacecraftDetail(
      minimalHtml,
      'https://www.isro.gov.in/MinimalSat.html'
    );

    const mission = normalizeSpacecraftMission(
      {
        serialNumber: '1',
        name: 'MinimalSat',
        category: null,
        detailUrl: 'https://www.isro.gov.in/MinimalSat.html',
        launchDateRaw: null,
        launchVehicle: null,
        statusRaw: null,
      },
      detail,
      'https://www.isro.gov.in/SpacecraftMissions.html'
    );

    const validated = spacecraftMissionSchema.parse(mission);
    expect(validated.description).toBe('MinimalSat is a sparse legacy page.');
    expect(validated.launchDate).toBeNull();
    expect(validated.launchYear).toBeNull();
    expect(validated.launchMass).toBeNull();
    expect(validated.launchMassKg).toBeNull();
    expect(validated.powerWatts).toBeNull();
    expect(validated.orbit).toEqual({
      summary: null,
      type: null,
      inclination: null,
    });
    expect(validated.images).toEqual([
      {
        url: 'https://www.isro.gov.in/images/minimalsat.jpg',
        alt: 'MinimalSat model',
        attribution: 'Credit: ISRO Archive',
      },
    ]);
  });

  it('normalizes varied date formats, ambiguous multi-module masses, and power units', () => {
    expect(normalizeDate('19/12/2018')).toEqual({
      isoDate: '2018-12-19',
      year: 2018,
    });
    expect(normalizeDate('2023-09-02')).toEqual({
      isoDate: '2023-09-02',
      year: 2023,
    });
    expect(normalizeDate('14 July 2023')).toEqual({
      isoDate: '2023-07-14',
      year: 2023,
    });
    expect(normalizeDate('29-02-2021')).toEqual({ isoDate: null, year: null });
    expect(normalizeDate('Expected 2026')).toEqual({
      isoDate: null,
      year: 2026,
    });

    // Multi-module mass without an explicit "Total:" should remain null rather than guessing
    expect(parseMassKg('Orbiter: 2379 kg, Lander: 1471 kg')).toBeNull();
    expect(parseMassKg('Module A: 500 kg Total: 1,250.5 kg')).toBe(1250.5);

    // Multi-value power should return null; single W/kW converts properly
    expect(parsePowerWatts('Orbiter: 1000 W, Lander: 650 W')).toBeNull();
    expect(parsePowerWatts('47 Watts')).toBe(47);
    expect(parsePowerWatts('1.8 kW')).toBe(1800);
  });

  it('rejects invalid override entries via Zod', () => {
    expect(() =>
      missionOverridesMapSchema.parse({
        'bhaskara-1': {
          launchDate: 'not-an-iso-date',
        },
      })
    ).toThrow();
  });

  it('leaves no leftover temp files on atomic write and preserves target on write error', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-fs-'));
    const targetFile = path.join(tmpDir, 'dataset.json');
    try {
      await writeJsonAtomic(targetFile, { ok: true, count: 1 });
      const entriesAfterSuccess = await fs.readdir(tmpDir);
      expect(entriesAfterSuccess).toEqual(['dataset.json']);

      // Circular JSON triggers serialization failure before rename
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      await expect(writeJsonAtomic(targetFile, circular)).rejects.toThrow();

      // Existing file content and directory remain clean
      const content = JSON.parse(await fs.readFile(targetFile, 'utf8'));
      expect(content).toEqual({ ok: true, count: 1 });
      expect(await fs.readdir(tmpDir)).toEqual(['dataset.json']);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
