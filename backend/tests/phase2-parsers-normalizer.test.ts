import fs from 'node:fs';
import path from 'node:path';
import {
  generateSpacecraftId,
  normalizeDate,
  normalizeMissionStatus,
  normalizeSpacecraftMission,
  parseMassKg,
  parsePowerWatts,
} from '../src/scrapers/mission.normalizer';
import { parseSpacecraftDetail } from '../src/scrapers/isro-detail.parser';
import { parseSpacecraftListing } from '../src/scrapers/isro-listing.parser';
import { spacecraftMissionSchema } from '../src/schemas/mission.schema';

const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const LISTING_URL = 'https://www.isro.gov.in/SpacecraftMissions.html';

function readFixture(filename: string): string {
  return fs.readFileSync(path.join(FIXTURES_DIR, filename), 'utf8');
}

describe('Phase 2: ISRO Parsers, Normalizers & Zod Schema', () => {
  it('parses the saved ISRO listing HTML fixture accurately', () => {
    const html = readFixture('isro-spacecraft-listing.html');
    const rows = parseSpacecraftListing(html, LISTING_URL);

    expect(rows.length).toBeGreaterThanOrEqual(130);

    const bhaskara = rows.find((r) => r.name === 'Bhaskara-1');
    expect(bhaskara).toEqual({
      serialNumber: '1',
      name: 'Bhaskara-1',
      category: 'Earth Observation',
      detailUrl: 'https://www.isro.gov.in/Bhaskara_I.html',
      launchDateRaw: '07-06-1979',
      launchVehicle: 'C-1Intercosmos',
      statusRaw: 'Not Operational',
    });

    // Rows without detail links (e.g., NISAR) still preserve listing metadata
    const nisar = rows.find((r) => r.name === 'NISAR');
    expect(nisar).toBeDefined();
    expect(nisar?.detailUrl).toBeNull();
    expect(nisar?.launchVehicle).toBe('GSLV-F16');

    // Duplicate detail URLs (SPADEX-A & SPADEX-B) are both extracted
    const spadexRows = rows.filter(
      (r) => r.detailUrl === 'https://www.isro.gov.in/mission_SpaDeX.html'
    );
    expect(spadexRows.map((r) => r.name)).toEqual(['SPADEX-A', 'SPADEX-B']);
  });

  it('parses and normalizes Bhaskara-1 (2-col table + fact box) into a valid schema', () => {
    const listingRows = parseSpacecraftListing(
      readFixture('isro-spacecraft-listing.html'),
      LISTING_URL
    );
    const bhaskaraRow = listingRows.find((r) => r.name === 'Bhaskara-1')!;
    const detail = parseSpacecraftDetail(
      readFixture('Bhaskara_I.html'),
      bhaskaraRow.detailUrl!
    );

    const normalized = normalizeSpacecraftMission(
      bhaskaraRow,
      detail,
      LISTING_URL
    );
    const parsed = spacecraftMissionSchema.parse(normalized);

    expect(parsed.id).toBe('bhaskara-1');
    expect(parsed.launchDate).toBe('1979-06-07');
    expect(parsed.launchYear).toBe(1979);
    expect(parsed.launchMassKg).toBe(442);
    expect(parsed.powerWatts).toBe(47);
    expect(parsed.launchLocation).toContain('Volgograd');
    expect(parsed.orbit.summary).toBe('519 x 541 km');
    expect(parsed.orbit.inclination).toBe('50.6 deg');
    expect(parsed.orbit.type).toBe('LEO (Low Earth Orbit)');
    // Duplicate top-level keys are stripped from specifications
    expect(parsed.specifications['Launch Mass']).toBeUndefined();
    expect(parsed.specifications['Power']).toBeUndefined();
    expect(parsed.specifications['Orbit']).toBeUndefined();
    expect(parsed.specifications['Manufacturer']).toBe('ISRO');
  });

  it('parses and normalizes Chandrayaan-3 (3-col parameter table + payload tables)', () => {
    const listingRows = parseSpacecraftListing(
      readFixture('isro-spacecraft-listing.html'),
      LISTING_URL
    );
    const ch3Row = listingRows.find((r) => r.name === 'Chandrayaan-3')!;
    const detail = parseSpacecraftDetail(
      readFixture('Chandrayaan3_Details.html'),
      ch3Row.detailUrl!
    );

    const normalized = normalizeSpacecraftMission(ch3Row, detail, LISTING_URL);
    const parsed = spacecraftMissionSchema.parse(normalized);

    expect(parsed.id).toBe('chandrayaan-3');
    expect(parsed.category).toBe('Space Science Missions');
    expect(parsed.launchDate).toBe('2023-07-14');
    expect(parsed.launchMassKg).toBe(3900);
    expect(parsed.payloads.length).toBeGreaterThanOrEqual(4);
    expect(parsed.description).toContain('Chandrayaan-3');
  });

  it('parses GSAT-7A (bilingual fact box + images, filters out PDF icon)', () => {
    const listingRows = parseSpacecraftListing(
      readFixture('isro-spacecraft-listing.html'),
      LISTING_URL
    );
    const gsatRow = listingRows.find((r) => r.name === 'GSAT-7A')!;
    const detail = parseSpacecraftDetail(
      readFixture('GSAT_7A.html'),
      gsatRow.detailUrl!
    );

    const normalized = normalizeSpacecraftMission(gsatRow, detail, LISTING_URL);
    const parsed = spacecraftMissionSchema.parse(normalized);

    expect(parsed.id).toBe('gsat-7a');
    expect(parsed.images.length).toBe(1);
    expect(parsed.images[0]?.url).toBe(
      'https://www.isro.gov.in/media_isro/image/media/Missions/Spacecraft/resized/gsat-7a_large.png.webp'
    );
    expect(parsed.images[0]?.alt).toBe('Image of GSAT-7A');
    expect(parsed.specifications['Manufacturer']).toBe('ISRO');
  });

  it('parses mission_SpaDeX.html (narrative + multiple images, no spec tables)', () => {
    const listingRows = parseSpacecraftListing(
      readFixture('isro-spacecraft-listing.html'),
      LISTING_URL
    );
    const spadexA = listingRows.find((r) => r.name === 'SPADEX-A')!;
    const detail = parseSpacecraftDetail(
      readFixture('mission_SpaDeX.html'),
      spadexA.detailUrl!
    );

    const normalized = normalizeSpacecraftMission(spadexA, detail, LISTING_URL);
    const parsed = spacecraftMissionSchema.parse(normalized);

    expect(parsed.id).toBe('spadex-a');
    expect(parsed.images.length).toBe(4);
    expect(parsed.description).toContain('SpaDeX mission');
  });

  it('normalizes dates, masses, power, statuses, and IDs safely', () => {
    expect(generateSpacecraftId('RISAT-1B (EOS-09)')).toBe('risat-1b-eos-09');
    expect(normalizeDate('07-06-1979')).toEqual({
      isoDate: '1979-06-07',
      year: 1979,
    });
    expect(normalizeDate('31-02-2020')).toEqual({ isoDate: null, year: null });
    expect(parseMassKg('1,425 kg')).toBe(1425);
    expect(parsePowerWatts('2.5 kW')).toBe(2500);
    expect(normalizeMissionStatus('Launch unsuccessful')).toBe(
      'Launch Unsuccessful'
    );
  });
});
