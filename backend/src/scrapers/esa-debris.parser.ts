import * as cheerio from 'cheerio';
import { EXTERNAL_SOURCES } from '../config/sources';
import {
  debrisStatsDatasetSchema,
  type DebrisStatsDataset,
} from '../schemas/debris.schema';
import { buildValidIsoDate, MONTH_MAP } from '../utils/date';
import { cleanText } from '../utils/text';

const APPROXIMATE_COUNT_SOURCE =
  '(\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:billion|million|thousand))?)';

/**
 * Parses a human-formatted count like "47620", "17,600 tonnes", "1.5 million", or "230 million".
 */
export function parseApproximateCount(rawText: string): number {
  const cleaned = cleanText(rawText).toLowerCase();
  const match = cleaned.match(
    /(\d[\d,]*(?:\.\d+)?)\s*(billion|million|thousand)?/
  );
  if (!match) {
    throw new Error(`Could not parse numeric count from "${rawText}"`);
  }

  const base = Number(match[1]!.replace(/,/g, ''));
  if (!Number.isFinite(base)) {
    throw new Error(`Invalid numeric value in "${rawText}"`);
  }

  const scale = match[2];
  const multiplier =
    scale === 'billion'
      ? 1_000_000_000
      : scale === 'million'
        ? 1_000_000
        : scale === 'thousand'
          ? 1_000
          : 1;

  return Math.round(base * multiplier);
}

/**
 * Parses "Last update: 17 November 2026" into ISO "2026-11-17".
 */
export function parseEsaUpdateDate(rawText: string): string {
  const match = cleanText(rawText).match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!match) {
    throw new Error(`Could not parse ESA update date from "${rawText}"`);
  }

  const day = Number(match[1]);
  const month = MONTH_MAP[match[2]!.toLowerCase()];
  const year = Number(match[3]);

  if (!month) {
    throw new Error(`Unknown month name in ESA update date "${rawText}"`);
  }

  const isoDate = buildValidIsoDate(year, month, day);
  if (!isoDate) {
    throw new Error(`Invalid calendar date in ESA update date "${rawText}"`);
  }

  return isoDate;
}

/**
 * Parses "reference population 02/2026" into "2026-02".
 */
export function parseReferenceEpoch(rawText: string): string {
  const match = cleanText(rawText).match(/\b(\d{2})\/(\d{4})\b/);
  if (!match) {
    throw new Error(`Could not parse MASTER reference epoch from "${rawText}"`);
  }
  return `${match[2]}-${match[1]}`;
}

/**
 * Parses the ESA DISCOSweb Space Environment Statistics HTML page into a validated DebrisStatsDataset.
 */
export function parseEsaDebrisStats(
  html: string,
  fetchedAtIso: string
): DebrisStatsDataset {
  const $ = cheerio.load(html);

  const lastUpdateText = $('p, em, div, span')
    .filter((_, el) => {
      const text = cleanText($(el).text());
      return /^last update:\s*\d{1,2}\s+[A-Za-z]+\s+\d{4}/i.test(text);
    })
    .first()
    .text();

  const asOf = parseEsaUpdateDate(lastUpdateText);

  const entries: Array<{ dt: string; dd: string }> = [];
  $('dl dt').each((_, dtEl) => {
    const dt = cleanText($(dtEl).text());
    const ddEl = $(dtEl).next('dd');
    const dd = cleanText(ddEl.text());
    if (dt && dd) {
      entries.push({ dt, dd });
    }
  });

  if (entries.length === 0) {
    throw new Error(
      'No definition-list statistics found on ESA DISCOSweb statistics page'
    );
  }

  const findEntry = (label: string, pattern: RegExp) => {
    const match = entries.find((entry) => pattern.test(entry.dt));
    if (!match) {
      throw new Error(
        `Missing expected ESA statistic "${label}" on DISCOSweb page`
      );
    }
    return match;
  };

  const stillInSpaceEntry = findEntry(
    'stillInSpace',
    /still\s+in\s+space/i
  );
  const functioningEntry = findEntry(
    'functioning',
    /still\s+functioning/i
  );
  const trackedEntry = findEntry(
    'tracked',
    /regularly\s+tracked/i
  );
  const totalMassEntry = findEntry(
    'totalMassTonnes',
    /total\s+mass\s+of\s+all\s+space\s+objects/i
  );
  const estimatedEntry = findEntry(
    'estimated',
    /statistical\s+models|master-8/i
  );

  const referenceEpoch = parseReferenceEpoch(estimatedEntry.dt);
  const estText = estimatedEntry.dd;

  const over10cmMatch = estText.match(
    new RegExp(`${APPROXIMATE_COUNT_SOURCE}\\s+space\\s+objects\\s+greater\\s+than\\s+10\\s*cm`, 'i')
  );
  const from1to10cmMatch = estText.match(
    new RegExp(`${APPROXIMATE_COUNT_SOURCE}\\s+space\\s+debris\\s+objects\\s+from\\s+greater\\s+than\\s+1\\s*cm\\s+to\\s+10\\s*cm`, 'i')
  );
  const from1mmTo1cmMatch = estText.match(
    new RegExp(`${APPROXIMATE_COUNT_SOURCE}\\s+space\\s+debris\\s+objects\\s+from\\s+greater\\s+than\\s+1\\s*mm\\s+to\\s+1\\s*cm`, 'i')
  );

  if (!over10cmMatch || !from1to10cmMatch || !from1mmTo1cmMatch) {
    throw new Error(
      `Could not parse all MASTER-8 debris size estimates from "${estText}"`
    );
  }

  return debrisStatsDatasetSchema.parse({
    schemaVersion: 1,
    asOf,
    source: 'ESA Space Debris Office, Space Environment Statistics',
    sourceUrl: EXTERNAL_SOURCES.esa.discosStatsUrl,
    reportUrl: EXTERNAL_SOURCES.esa.environmentReport2026Url,
    fetchedAt: fetchedAtIso,
    tracked: parseApproximateCount(trackedEntry.dd),
    stillInSpace: parseApproximateCount(stillInSpaceEntry.dd),
    functioning: parseApproximateCount(functioningEntry.dd),
    totalMassTonnes: parseApproximateCount(totalMassEntry.dd),
    estimated: {
      over10cm: parseApproximateCount(over10cmMatch[1]!),
      from1to10cm: parseApproximateCount(from1to10cmMatch[1]!),
      from1mmTo1cm: parseApproximateCount(from1mmTo1cmMatch[1]!),
      referenceEpoch,
    },
  });
}
