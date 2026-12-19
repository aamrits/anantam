import * as cheerio from 'cheerio';
import type {
  IsroLaunch,
  LaunchOutcome,
  LaunchOutcomeSource,
  LaunchOverridesMap,
} from '../schemas/launch.schema';
import { parseMonthDayYearDate } from '../utils/date';
import { cleanNullableText, cleanText, slugify } from '../utils/text';
import { resolveUrl } from '../utils/url';

const FAILURE_REMARK_PATTERNS = ['mission unsuccessful', 'not accomplished'];

/**
 * Parses ISRO launch date strings (e.g. "Sept 04, 2026", "Jan 05, 2026", "September 4, 2026").
 * Returns null if the date cannot be parsed or is not a valid calendar date.
 */
export function parseLaunchDate(
  rawDate: string | null | undefined
): { isoDate: string; year: number } | null {
  return parseMonthDayYearDate(rawDate);
}

/**
 * Splits a Name cell into a clean vehicle code and optional trailing payload name.
 */
export function splitVehicleAndPayloadFromName(rawName: string): {
  vehicleCode: string;
  namePayload: string | null;
} {
  const cleaned = cleanText(rawName);
  const slashIdx = cleaned.indexOf('/');

  if (slashIdx !== -1) {
    const left = cleanText(cleaned.slice(0, slashIdx));
    const right = cleanText(cleaned.slice(slashIdx + 1)).replace(
      /\s+mission$/i,
      ''
    );
    return {
      vehicleCode: left || cleaned,
      namePayload: right.length > 0 ? right : null,
    };
  }

  // Handle vehicle-first names without a slash (e.g. "LVM3-M6 Blue Bird Block2 Mission")
  const spacePrefixMatch = cleaned.match(
    /^((?:PSLV|GSLV|LVM3|SSLV|ASLV|SLV-3)[-\w]*)\s+(.+)$/i
  );
  if (spacePrefixMatch) {
    const vehicleCode = cleanText(spacePrefixMatch[1]);
    const rest = cleanText(spacePrefixMatch[2]).replace(/\s+mission$/i, '');
    return {
      vehicleCode,
      namePayload: rest.length > 0 ? rest : null,
    };
  }

  return { vehicleCode: cleaned, namePayload: null };
}

/**
 * Splits multi-payload cells on commas, "&", "and", and line breaks; trims, drops empties, deduplicates.
 */
export function splitPayloads(rawPayload: string | null | undefined): string[] {
  if (!rawPayload) {
    return [];
  }

  const normalized = rawPayload.replace(/\u00a0/g, ' ');
  const parts = normalized
    .split(/(?:,|\r?\n|&|\band\b)/i)
    .map((part) => cleanText(part))
    .filter((part) => part.length > 0);

  return Array.from(new Set(parts));
}

/**
 * Detects launch outcome from ISRO remarks using case-insensitive substring matching.
 */
export function detectLaunchOutcome(rawRemarks: string | null | undefined): {
  outcome: LaunchOutcome;
  outcomeSource: LaunchOutcomeSource;
  remarks: string | null;
} {
  const remarks = cleanNullableText(rawRemarks);
  if (!remarks) {
    return { outcome: 'success', outcomeSource: 'no-remark', remarks: null };
  }

  const lower = remarks.toLowerCase();
  const isFailure = FAILURE_REMARK_PATTERNS.some((pattern) =>
    lower.includes(pattern)
  );

  if (isFailure) {
    return { outcome: 'failure', outcomeSource: 'isro-remark', remarks };
  }

  return { outcome: 'success', outcomeSource: 'no-remark', remarks };
}

/**
 * Builds a stable lowercase slug ID from vehicleCode + ISO date, deduplicating collisions.
 */
export function buildLaunchId(
  vehicleCode: string,
  isoDate: string,
  seenCounts: Map<string, number>
): { id: string; duplicateOfBase: boolean } {
  const baseSlug = slugify(`${vehicleCode}-${isoDate}`);

  const count = (seenCounts.get(baseSlug) ?? 0) + 1;
  seenCounts.set(baseSlug, count);

  if (count === 1) {
    return { id: baseSlug, duplicateOfBase: false };
  }

  return { id: `${baseSlug}-${count}`, duplicateOfBase: true };
}

interface LaunchColumnMap {
  name: number;
  launchDate: number;
  launcherType: number;
  payload: number;
  remarks: number;
}

function mapLaunchHeaders(headerTexts: string[]): LaunchColumnMap {
  const normalized = headerTexts.map((h) =>
    cleanText(h.replace(/[⇅▲▼]/g, '')).toLowerCase()
  );

  const findRequired = (label: string, matcher: (h: string) => boolean): number => {
    const idx = normalized.findIndex(matcher);
    if (idx === -1) {
      throw new Error(
        `Missing required column header "${label}" in ISRO LaunchMissions table (found: ${normalized.join(', ')})`
      );
    }
    return idx;
  };

  return {
    name: findRequired('Name', (h) => h === 'name' || h.includes('mission name')),
    launchDate: findRequired('Launch Date', (h) => h.includes('launch date')),
    launcherType: findRequired('Launcher Type', (h) => h.includes('launcher type')),
    payload: findRequired('Payload', (h) => h.includes('payload')),
    remarks: findRequired('Remarks', (h) => h.includes('remark')),
  };
}

export interface ParseLaunchesResult {
  launches: IsroLaunch[];
  totalRows: number;
  skippedRows: number;
  warnings: string[];
}

/**
 * Parses ISRO LaunchMissions.html into sorted IsroLaunch records.
 */
export function parseLaunchesListingHtml(
  html: string,
  listingUrl: string
): ParseLaunchesResult {
  const $ = cheerio.load(html);
  const table = $('table').first();
  if (table.length === 0) {
    throw new Error('No table found on ISRO Launch Missions page');
  }

  const rows = table.find('tr').toArray();
  if (rows.length < 2) {
    throw new Error('ISRO Launch Missions table contains no data rows');
  }

  const headerTexts = $(rows[0])
    .find('th, td')
    .map((_, cell) => $(cell).text())
    .get();
  const cols = mapLaunchHeaders(headerTexts);

  const seenIds = new Map<string, number>();
  const warnings: string[] = [];
  const launches: IsroLaunch[] = [];
  let totalRows = 0;
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const cells = $(rows[i]).find('th, td');
    if (cells.length === 0) {
      continue;
    }

    totalRows += 1;

    const nameCell = cells.eq(cols.name);
    const name = cleanText(nameCell.text());
    const launchDateRaw = cleanText(cells.eq(cols.launchDate).text());
    const parsedDate = parseLaunchDate(launchDateRaw);

    if (!name || !parsedDate) {
      skippedRows += 1;
      warnings.push(
        `Skipped row ${i} ("${name || 'unnamed'}"): unparseable launch date "${launchDateRaw}"`
      );
      continue;
    }

    const { vehicleCode, namePayload } = splitVehicleAndPayloadFromName(name);
    const rawPayloadCell = cells.eq(cols.payload).text();
    let payloads = splitPayloads(rawPayloadCell);
    if (payloads.length === 0 && namePayload) {
      payloads = splitPayloads(namePayload);
    }

    const { id, duplicateOfBase } = buildLaunchId(
      vehicleCode,
      parsedDate.isoDate,
      seenIds
    );
    if (duplicateOfBase) {
      warnings.push(
        `Duplicate launch ID base for "${vehicleCode}" on ${parsedDate.isoDate}; assigned "${id}"`
      );
    }

    const { outcome, outcomeSource, remarks } = detectLaunchOutcome(
      cells.eq(cols.remarks).text()
    );

    const href = nameCell.find('a').first().attr('href');
    const sourceUrl = resolveUrl(listingUrl, href) ?? listingUrl;

    launches.push({
      id,
      name,
      vehicleCode,
      launcherType: cleanNullableText(cells.eq(cols.launcherType).text()),
      launchDate: parsedDate.isoDate,
      launchDateRaw,
      launchYear: parsedDate.year,
      payloads,
      outcome,
      outcomeSource,
      remarks,
      sourceUrl,
    });
  }

  launches.sort((a, b) => b.launchDate.localeCompare(a.launchDate));

  return { launches, totalRows, skippedRows, warnings };
}

/**
 * Applies manual overrides by launch ID, setting outcomeSource to "override".
 */
export function applyLaunchOverrides(
  launches: readonly IsroLaunch[],
  overrides: LaunchOverridesMap
): {
  launches: IsroLaunch[];
  appliedCount: number;
  unmatchedOverrideIds: string[];
} {
  const matchedIds = new Set<string>();
  let appliedCount = 0;

  const updated = launches.map((launch) => {
    const override = overrides[launch.id];
    if (!override) {
      return { ...launch, payloads: [...launch.payloads] };
    }

    matchedIds.add(launch.id);
    appliedCount += 1;

    return {
      ...launch,
      payloads: [...launch.payloads],
      outcome: override.outcome ?? launch.outcome,
      outcomeSource: 'override' as const,
      ...(override.note !== undefined ? { note: override.note } : {}),
      sourceUrl: override.sourceUrl ?? launch.sourceUrl,
    };
  });

  const unmatchedOverrideIds = Object.keys(overrides).filter(
    (id) => !matchedIds.has(id)
  );

  return { launches: updated, appliedCount, unmatchedOverrideIds };
}
