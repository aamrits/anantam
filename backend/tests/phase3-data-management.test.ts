import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runIsroScrapeJob } from '../src/jobs/scrape-isro.job';
import { mergeMissionOverrides } from '../src/scrapers/override-merger';
import { JsonMissionsRepository } from '../src/repositories/missions.repository';
import type {
  IsroMissionsDataset,
  SpacecraftMission,
} from '../src/schemas/mission.types';
import { writeJsonAtomic } from '../src/utils/fs';
import {
  findDuplicateMissionIds,
  validateMissionsDataset,
} from '../src/schemas/mission.validator';

function makeMission(
  id: string,
  name: string,
  overrides: Partial<SpacecraftMission> = {}
): SpacecraftMission {
  return {
    id,
    name,
    category: 'Earth Observation',
    description: 'Test description',
    launchDate: '1979-06-07',
    launchDateRaw: '07-06-1979',
    launchYear: 1979,
    launchVehicle: 'C-1Intercosmos',
    launchLocation: 'Volgograd',
    missionLife: 'One year (nominal)',
    missionStatus: 'Not Operational',
    launchMass: '442 kg',
    launchMassKg: 442,
    powerWatts: 47,
    payloads: ['SAMIR'],
    orbit: {
      summary: '519 x 541 km',
      type: 'LEO',
      inclination: '50.6 deg',
    },
    images: [],
    specifications: { Manufacturer: 'ISRO' },
    sourceUrl: `https://www.isro.gov.in/${id}.html`,
    listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
    ...overrides,
  };
}

function makeDataset(missions: SpacecraftMission[]): IsroMissionsDataset {
  return {
    source: 'isro-spacecraft-missions',
    fetchedAt: '2026-12-04T00:00:00.000Z',
    totalRecords: missions.length,
    missions,
  };
}

async function createTempRepo(): Promise<{
  rootDir: string;
  repository: JsonMissionsRepository;
}> {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-p3-'));
  const repository = new JsonMissionsRepository({
    rawDir: path.join(rootDir, 'raw'),
    processedDir: path.join(rootDir, 'processed'),
    overridesDir: path.join(rootDir, 'overrides'),
  });
  return { rootDir, repository };
}

describe('Phase 3: Validation, Overrides, Atomic Writes & Ingestion Job', () => {
  it('detects duplicate spacecraft IDs and rejects invalid datasets', () => {
    const m1 = makeMission('bhaskara-1', 'Bhaskara-1');
    const m2 = makeMission('bhaskara-1', 'Bhaskara-1 Duplicate');

    expect(findDuplicateMissionIds([m1, m2])).toEqual(['bhaskara-1']);
    expect(() => validateMissionsDataset(makeDataset([m1, m2]))).toThrow(
      'duplicate spacecraft IDs detected: bhaskara-1'
    );
  });

  it('rejects unexpected reductions in record count against previous dataset', () => {
    const previous = makeDataset(
      Array.from({ length: 20 }, (_, i) =>
        makeMission(`sat-${i + 1}`, `Sat ${i + 1}`)
      )
    );
    const shrunk = makeDataset([makeMission('sat-1', 'Sat 1')]);

    expect(() =>
      validateMissionsDataset(shrunk, { previousDataset: previous })
    ).toThrow('unexpected record count drop');
  });

  it('merges manual overrides with precedence without mutating scraped data', async () => {
    const { rootDir, repository } = await createTempRepo();
    try {
      const scrapedMission = makeMission('bhaskara-1', 'Bhaskara-1');
      const scrapedDataset = makeDataset([scrapedMission]);
      await repository.saveScrapedDataset(scrapedDataset);

      await writeJsonAtomic(repository.paths.overridesFilePath, {
        'bhaskara-1': {
          missionLife: 'Nearly seventeen years',
          additionalDescription: 'Manually verified additional information',
          orbit: { type: 'Low Earth Orbit (Verified)' },
        },
      });

      const merged = await repository.getDataset();
      expect(merged.missions[0]?.missionLife).toBe('Nearly seventeen years');
      expect(merged.missions[0]?.additionalDescription).toBe(
        'Manually verified additional information'
      );
      expect(merged.missions[0]?.orbit.type).toBe('Low Earth Orbit (Verified)');
      expect(merged.missions[0]?.orbit.summary).toBe('519 x 541 km');

      // Original scraped dataset on disk remains untouched
      const reloadedScraped = await repository.loadScrapedDataset();
      expect(reloadedScraped?.missions[0]?.missionLife).toBe(
        'One year (nominal)'
      );
      expect(
        reloadedScraped?.missions[0]?.additionalDescription
      ).toBeUndefined();

      // Pure helper also preserves input immutability
      const pureMerged = mergeMissionOverrides([scrapedMission], {
        'bhaskara-1': { missionLife: 'Updated' },
      });
      expect(pureMerged[0]?.missionLife).toBe('Updated');
      expect(scrapedMission.missionLife).toBe('One year (nominal)');
    } finally {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });

  it('writes JSON atomically and preserves previous valid dataset when ingestion fails', async () => {
    const { rootDir, repository } = await createTempRepo();
    try {
      const initialDataset = makeDataset([
        makeMission('bhaskara-1', 'Bhaskara-1'),
        makeMission('rs-d1', 'RS-D1'),
      ]);
      await repository.saveScrapedDataset(initialDataset);

      await expect(
        runIsroScrapeJob({
          listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
          repository,
          scraper: {
            async scrapeAll() {
              throw new Error('Network unreachable');
            },
          },
        })
      ).rejects.toThrow('Network unreachable');

      // Previous dataset is intact and ingestion report captured the failure
      const preserved = await repository.loadScrapedDataset();
      expect(preserved?.totalRecords).toBe(2);

      const reportRaw = await fs.readFile(
        repository.paths.reportFilePath,
        'utf8'
      );
      const report = JSON.parse(reportRaw) as {
        datasetUpdated: boolean;
        failedUrls: Array<{ error: string }>;
      };
      expect(report.datasetUpdated).toBe(false);
      expect(report.failedUrls[0]?.error).toContain('Network unreachable');
    } finally {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });
});
