import path from 'node:path';
import { EXTERNAL_SOURCES } from '../config/sources';
import type { AsteroidsReport } from '../schemas/asteroid.schema';
import { buildAsteroidsReport } from '../scrapers/nasa-asteroids.parser';
import { getUtcDateString } from '../utils/date';
import { writeJsonAtomic } from '../utils/fs';

export { getUtcDateString };

export interface RunFetchAsteroidsJobOptions {
  processedDir: string;
  apiKey: string;
  fetchJson: (url: string) => Promise<unknown>;
  now?: () => Date;
}

export function buildNasaNeoWsFeedUrl(dateUtc: string, apiKey: string): string {
  const params = new URLSearchParams({
    start_date: dateUtc,
    end_date: dateUtc,
    api_key: apiKey,
  });
  return `${EXTERNAL_SOURCES.nasa.neowsFeedUrl}?${params.toString()}`;
}

/**
 * Fetches today's (UTC) NASA NeoWs feed, validates it, and atomically writes asteroids-report.json.
 * Leaves any existing file untouched if fetching or validation fails.
 */
export async function runFetchAsteroidsJob(
  options: RunFetchAsteroidsJobOptions
): Promise<AsteroidsReport> {
  const nowDate = (options.now ?? (() => new Date()))();
  const dateUtc = getUtcDateString(nowDate);
  const fetchedAtIso = nowDate.toISOString();
  const feedUrl = buildNasaNeoWsFeedUrl(dateUtc, options.apiKey);

  const rawFeed = await options.fetchJson(feedUrl);
  const report = buildAsteroidsReport(rawFeed, dateUtc, fetchedAtIso);

  const outputFilePath = path.join(
    options.processedDir,
    'asteroids-report.json'
  );
  await writeJsonAtomic(outputFilePath, report);

  return report;
}
