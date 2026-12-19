import path from 'node:path';
import { EXTERNAL_SOURCES } from '../config/sources';
import {
  debrisStatsDatasetSchema,
  type DebrisStatsDataset,
} from '../schemas/debris.schema';
import { parseEsaDebrisStats } from '../scrapers/esa-debris.parser';
import { runFetchAndSaveJob } from './fetch-job.utils';

export interface RunFetchDebrisStatsOptions {
  processedDir: string;
  fetchHtml: (url: string) => Promise<string>;
  now?: () => Date;
}

/**
 * Fetches ESA DISCOSweb space debris statistics, validates with Zod, and writes atomically if changed.
 * Preserves any existing valid debris-stats.json on failure.
 */
export async function runFetchDebrisStatsJob(
  options: RunFetchDebrisStatsOptions
): Promise<{ dataset: DebrisStatsDataset; changed: boolean }> {
  return runFetchAndSaveJob({
    sourceUrl: EXTERNAL_SOURCES.esa.discosStatsUrl,
    outputFilePath: path.join(options.processedDir, 'debris-stats.json'),
    fetchText: options.fetchHtml,
    parse: parseEsaDebrisStats,
    previousSchema: debrisStatsDatasetSchema,
    now: options.now,
  });
}
