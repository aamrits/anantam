import { normalizeSpacecraftMission } from '../scrapers/mission.normalizer';
import { mergeMissionOverrides } from '../scrapers/override-merger';
import type { MissionsRepository } from '../repositories/missions.repository';
import type { ScrapeIsroMissionsResult } from '../scrapers/isro.scraper';
import type {
  IngestionReport,
  IsroMissionsDataset,
} from '../schemas/mission.types';
import { validateMissionsDataset } from '../schemas/mission.validator';

export interface IsroScraperRunner {
  scrapeAll(): Promise<ScrapeIsroMissionsResult>;
}

export interface RunIsroScrapeJobOptions {
  listingUrl: string;
  scraper: IsroScraperRunner;
  repository: MissionsRepository;
  maxDetailFailureRatio?: number;
  allowCountDrop?: boolean;
  now?: () => Date;
}

/**
 * Executes the full ISRO Spacecraft Missions ingestion pipeline with validation and atomic saves.
 * Preserves any existing valid dataset if scraping or validation fails.
 */
export async function runIsroScrapeJob(
  options: RunIsroScrapeJobOptions
): Promise<{ dataset: IsroMissionsDataset; report: IngestionReport }> {
  const now = options.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const maxDetailFailureRatio = options.maxDetailFailureRatio ?? 0.2;

  const report: IngestionReport = {
    startedAt,
    completedAt: startedAt,
    listingUrl: options.listingUrl,
    discoveredRows: 0,
    uniqueDetailUrls: 0,
    succeededDetailUrls: 0,
    failedUrls: [],
    totalMissionsProduced: 0,
    datasetUpdated: false,
    notes: [],
  };

  try {
    const previousDataset = await options.repository
      .loadScrapedDataset()
      .catch(() => null);

    const scrapeResult = await options.scraper.scrapeAll();

    report.discoveredRows = scrapeResult.listingRows.length;
    report.uniqueDetailUrls = scrapeResult.uniqueDetailUrlsCount;
    report.succeededDetailUrls = scrapeResult.detailPagesByUrl.size;
    report.failedUrls = scrapeResult.failedUrls;

    if (scrapeResult.uniqueDetailUrlsCount > 0) {
      const failureRatio =
        scrapeResult.failedUrls.length / scrapeResult.uniqueDetailUrlsCount;
      if (failureRatio > maxDetailFailureRatio) {
        throw new Error(
          `Detail-page failure ratio too high: ${scrapeResult.failedUrls.length}/${scrapeResult.uniqueDetailUrlsCount} (${Math.round(failureRatio * 100)}%) failed`
        );
      }
    }

    if (scrapeResult.failedUrls.length > 0) {
      report.notes.push(
        `${scrapeResult.failedUrls.length} detail page(s) failed; partial records retained from listing table.`
      );
    }

    const missions = scrapeResult.listingRows.map((row) => {
      const detail = row.detailUrl
        ? scrapeResult.detailPagesByUrl.get(row.detailUrl)
        : undefined;
      return normalizeSpacecraftMission(row, detail, scrapeResult.listingUrl);
    });

    const candidateDataset: IsroMissionsDataset = {
      source: 'isro-spacecraft-missions',
      fetchedAt: now().toISOString(),
      totalRecords: missions.length,
      missions,
    };

    const validatedScraped = validateMissionsDataset(candidateDataset, {
      previousDataset,
      allowCountDrop: options.allowCountDrop,
    });

    // Verify existing overrides merge cleanly against the newly scraped dataset before publishing
    const overrides = await options.repository.loadOverrides();
    const mergedMissions = mergeMissionOverrides(
      validatedScraped.missions,
      overrides
    );
    validateMissionsDataset(
      {
        ...validatedScraped,
        totalRecords: mergedMissions.length,
        missions: mergedMissions,
      },
      { allowCountDrop: true }
    );

    await options.repository.saveScrapedDataset(validatedScraped, {
      allowCountDrop: options.allowCountDrop,
      previousDataset,
      skipValidation: true,
    });

    report.totalMissionsProduced = validatedScraped.totalRecords;
    report.datasetUpdated = true;
    report.completedAt = now().toISOString();
    await options.repository.saveIngestionReport(report);

    return { dataset: validatedScraped, report };
  } catch (error) {
    report.datasetUpdated = false;
    report.completedAt = now().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    report.notes.push(`Ingestion aborted; previous dataset preserved. Error: ${message}`);

    if (report.failedUrls.length === 0) {
      report.failedUrls.push({
        url: options.listingUrl,
        stage: 'listing',
        error: message,
        attempts: 1,
      });
    }

    await options.repository.saveIngestionReport(report).catch(() => undefined);
    throw error;
  }
}
