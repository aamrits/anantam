import * as cheerio from 'cheerio';
import { EXTERNAL_SOURCES } from '../config/sources';
import {
  eclipseDatasetSchema,
  type EclipseDataset,
  type EclipseItem,
} from '../schemas/space-events.schema';
import { parseMonthDayYearDate } from '../utils/date';
import { cleanText, slugify } from '../utils/text';

export const NASA_FUTURE_ECLIPSES_URL = EXTERNAL_SOURCES.nasa.futureEclipsesUrl;

function extractVisibilityRegion(description: string): string {
  const match = description.match(/will be visible in\s+([^.]+)/i);
  if (match && match[1]) {
    return cleanText(match[1]);
  }
  return description;
}

/**
 * Parses the NASA Future Eclipses Solar Eclipses table into a validated EclipseDataset.
 */
export function parseNasaSolarEclipses(
  html: string,
  fetchedAtIso: string,
  sourceUrl = NASA_FUTURE_ECLIPSES_URL
): EclipseDataset {
  const $ = cheerio.load(html);
  const tables = $('table').toArray();

  const solarTable = tables.find((table) => {
    const headers = $(table)
      .find('tr')
      .first()
      .find('th, td')
      .map((_, cell) => cleanText($(cell).text()).toLowerCase())
      .get();
    return (
      headers.some((h) => h.includes('date')) &&
      headers.some((h) => h.includes('solar eclipse type'))
    );
  });

  if (!solarTable) {
    throw new Error(
      'Solar Eclipses table not found on NASA Future Eclipses page'
    );
  }

  const rows = $(solarTable).find('tr').toArray();
  const headerTexts = $(rows[0])
    .find('th, td')
    .map((_, cell) => cleanText($(cell).text()).toLowerCase())
    .get();

  const dateIdx = headerTexts.findIndex((h) => h.includes('date'));
  const typeIdx = headerTexts.findIndex((h) => h.includes('solar eclipse type'));
  const visIdx = headerTexts.findIndex((h) => h.includes('visibility'));

  if (dateIdx === -1 || typeIdx === -1 || visIdx === -1) {
    throw new Error('Missing expected columns in NASA Solar Eclipses table');
  }

  const events: EclipseItem[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const cells = $(rows[i]).find('th, td');
    if (cells.length < 3) {
      continue;
    }

    const dateRaw = cleanText(cells.eq(dateIdx).text());
    const eclipseType = cleanText(cells.eq(typeIdx).text());
    const description = cleanText(cells.eq(visIdx).text());

    if (!dateRaw && !eclipseType && !description) {
      continue;
    }

    const parsedDate = parseMonthDayYearDate(dateRaw);
    if (!parsedDate || !eclipseType || !description) {
      continue;
    }

    const typeSlug = slugify(eclipseType);
    events.push({
      id: `${typeSlug}-${parsedDate.isoDate}`,
      date: parsedDate.isoDate,
      dateRaw,
      eclipseType,
      visibility: extractVisibilityRegion(description),
      description,
    });
  }

  if (events.length === 0) {
    throw new Error('Parsed 0 solar eclipse records from NASA Future Eclipses');
  }

  return eclipseDatasetSchema.parse({
    schemaVersion: 1,
    type: 'eclipse',
    source: 'NASA Science',
    sourceUrl,
    fetchedAt: fetchedAtIso,
    totalRecords: events.length,
    events,
  });
}
