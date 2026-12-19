import path from 'node:path';
import {
  isroLaunchesDatasetSchema,
  launchOverridesMapSchema,
  type IsroLaunchesDataset,
  type LaunchOverridesMap,
} from '../schemas/launch.schema';
import {
  applyLaunchOverrides,
  parseLaunchesListingHtml,
} from '../scrapers/isro-launches.parser';
import { readJsonIfExists, writeJsonAtomic } from '../utils/fs';

export interface FetchLaunchesSummary {
  rowsFound: number;
  rowsSkipped: number;
  failuresDetected: number;
  overridesApplied: number;
  changed: boolean;
  warnings: string[];
}

export interface RunFetchLaunchesJobOptions {
  listingUrl: string;
  processedDir: string;
  overridesDir: string;
  fetchHtml: (url: string) => Promise<string>;
  now?: () => Date;
  allowLowerCount?: boolean;
}

/**
 * Validates safety guardrails against an optional previous dataset and writes atomically if changed.
 */
export async function validateAndSaveLaunches(params: {
  dataset: IsroLaunchesDataset;
  totalRows: number;
  skippedRows: number;
  outputFilePath: string;
  allowLowerCount?: boolean;
}): Promise<{ changed: boolean }> {
  const validated = isroLaunchesDatasetSchema.parse(params.dataset);

  if (validated.launches.length === 0) {
    throw new Error('Aborting write: 0 launch rows parsed.');
  }

  if (params.totalRows > 0 && params.skippedRows / params.totalRows > 0.05) {
    const pct = ((params.skippedRows / params.totalRows) * 100).toFixed(1);
    throw new Error(
      `Aborting write: ${params.skippedRows}/${params.totalRows} rows (${pct}%) failed to parse (limit: 5%).`
    );
  }

  const previousRaw = await readJsonIfExists<unknown>(params.outputFilePath);
  const previousParsed = previousRaw
    ? isroLaunchesDatasetSchema.safeParse(previousRaw)
    : null;
  const previous = previousParsed?.success ? previousParsed.data : null;

  if (
    previous &&
    !params.allowLowerCount &&
    validated.launches.length < previous.launches.length
  ) {
    throw new Error(
      `Aborting write: new row count (${validated.launches.length}) is lower than previous count (${previous.launches.length}).`
    );
  }

  if (
    previous &&
    JSON.stringify(previous.launches) === JSON.stringify(validated.launches)
  ) {
    return { changed: false };
  }

  await writeJsonAtomic(params.outputFilePath, validated);
  return { changed: true };
}

/**
 * Fetches, parses, applies overrides, validates, and atomically writes isro-launches.json.
 */
export async function runFetchLaunchesJob(
  options: RunFetchLaunchesJobOptions
): Promise<{ dataset: IsroLaunchesDataset; summary: FetchLaunchesSummary }> {
  const now = options.now ?? (() => new Date());
  const outputFilePath = path.join(options.processedDir, 'isro-launches.json');
  const overridesFilePath = path.join(
    options.overridesDir,
    'launch-overrides.json'
  );

  const html = await options.fetchHtml(options.listingUrl);
  const parsed = parseLaunchesListingHtml(html, options.listingUrl);

  const rawOverrides = await readJsonIfExists<unknown>(overridesFilePath);
  const overrides: LaunchOverridesMap = rawOverrides
    ? launchOverridesMapSchema.parse(rawOverrides)
    : {};

  const { launches, appliedCount, unmatchedOverrideIds } = applyLaunchOverrides(
    parsed.launches,
    overrides
  );

  const warnings = [...parsed.warnings];
  for (const unmatchedId of unmatchedOverrideIds) {
    warnings.push(`Override ID "${unmatchedId}" matched no launch row.`);
  }

  const candidateDataset: IsroLaunchesDataset = {
    source: 'isro-launch-missions',
    fetchedAt: now().toISOString(),
    totalRecords: launches.length,
    launches,
  };

  const { changed } = await validateAndSaveLaunches({
    dataset: candidateDataset,
    totalRows: parsed.totalRows,
    skippedRows: parsed.skippedRows,
    outputFilePath,
    allowLowerCount: options.allowLowerCount,
  });

  const failuresDetected = launches.filter(
    (launch) => launch.outcome === 'failure'
  ).length;

  return {
    dataset: candidateDataset,
    summary: {
      rowsFound: parsed.totalRows,
      rowsSkipped: parsed.skippedRows,
      failuresDetected,
      overridesApplied: appliedCount,
      changed,
      warnings,
    },
  };
}
