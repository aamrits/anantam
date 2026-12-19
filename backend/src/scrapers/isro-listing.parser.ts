import * as cheerio from 'cheerio';
import type { ListingSpacecraftRow } from '../schemas/mission.types';
import { cleanNullableText, cleanText } from '../utils/text';
import { resolveUrl } from '../utils/url';

interface ColumnIndices {
  serialNumber: number;
  satellite: number;
  launchDate: number;
  launchVehicle: number;
  status: number;
}

function detectColumnIndices(headerTexts: string[]): ColumnIndices {
  const findIndex = (pattern: RegExp, fallback: number): number => {
    const idx = headerTexts.findIndex((text) => pattern.test(text));
    return idx >= 0 ? idx : fallback;
  };

  return {
    serialNumber: findIndex(/sl\s*no|serial/i, 0),
    satellite: findIndex(/satellite|spacecraft|name/i, 1),
    launchDate: findIndex(/launch\s*date|date/i, 2),
    launchVehicle: findIndex(/launch\s*vehicle|vehicle/i, 3),
    status: findIndex(/status/i, 4),
  };
}

/**
 * Parses the ISRO Spacecraft Missions listing HTML table into structured listing rows.
 */
export function parseSpacecraftListing(
  html: string,
  listingUrl: string
): ListingSpacecraftRow[] {
  const $ = cheerio.load(html);

  const tables = $('table').toArray();
  if (tables.length === 0) {
    throw new Error('No tables found on ISRO Spacecraft Missions listing page');
  }

  const targetTable =
    tables.find((table) => {
      const headers = $(table)
        .find('tr')
        .first()
        .find('th, td')
        .map((_, cell) => cleanText($(cell).text()))
        .get();
      return (
        headers.some((h) => /satellite|spacecraft/i.test(h)) &&
        headers.some((h) => /launch\s*date|status/i.test(h))
      );
    }) ?? tables[0]!;

  const rows = $(targetTable).find('tr').toArray();
  if (rows.length < 2) {
    throw new Error('ISRO Spacecraft Missions table contains no data rows');
  }

  const headerTexts = $(rows[0])
    .find('th, td')
    .map((_, cell) => cleanText($(cell).text()))
    .get();
  const cols = detectColumnIndices(headerTexts);

  const results: ListingSpacecraftRow[] = [];
  let currentCategory: string | null = null;

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i]!;
    const cells = $(row).find('th, td');

    if (cells.length === 0) {
      continue;
    }

    if (cells.length === 1) {
      const categoryText = cleanNullableText(cells.eq(0).text());
      if (categoryText) {
        currentCategory = categoryText;
      }
      continue;
    }

    const satelliteCell = cells.eq(cols.satellite);
    const name = cleanText(satelliteCell.text());
    if (!name) {
      continue;
    }

    const href = satelliteCell.find('a').first().attr('href');
    const detailUrl = resolveUrl(listingUrl, href);

    results.push({
      serialNumber: cleanNullableText(cells.eq(cols.serialNumber).text()),
      name,
      category: currentCategory,
      detailUrl,
      launchDateRaw: cleanNullableText(cells.eq(cols.launchDate).text()),
      launchVehicle: cleanNullableText(cells.eq(cols.launchVehicle).text()),
      statusRaw: cleanNullableText(cells.eq(cols.status).text()),
    });
  }

  return results;
}
