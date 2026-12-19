import type {
  ListingSpacecraftRow,
  ParsedDetailPage,
  SpacecraftMission,
} from '../schemas/mission.types';
import { buildValidIsoDate, MONTH_MAP } from '../utils/date';
import { cleanNullableText, cleanText, slugify } from '../utils/text';

export const ISRO_SPEC_PATTERNS = {
  payloads: [/^science\s*payloads?$/i, /^payloads?$/i],
  launchDate: [/^launch\s*date$/i],
  launchVehicle: [/^launch\s*vehicle$/i],
  launchLocation: [
    /^launch\s*site$/i,
    /^launch\s*location$/i,
    /^launch\s*pad$/i,
  ],
  category: [/^type\s*of\s*satellite$/i, /^satellite\s*type$/i, /^mission$/i],
  missionLife: [/^mission\s*life(?:\s*\(.*\))?$/i, /^design\s*life$/i],
  launchMass: [/^launch\s*mass$/i, /^weight$/i, /^mass$/i],
  power: [/^power(?:\s*generation)?$/i, /^onboard\s*power$/i],
  orbitSummary: [/^orbit$/i],
  orbitType: [/^orbit\s*type$/i],
  inclination: [/^inclination$/i],
} as const satisfies Record<string, readonly RegExp[]>;

/**
 * Specification keys already represented by dedicated top-level SpacecraftMission fields.
 */
const TOP_LEVEL_SPEC_KEY_PATTERNS: readonly RegExp[] =
  Object.values(ISRO_SPEC_PATTERNS).flat();

function stripDuplicateSpecifications(
  specs: Record<string, string> | undefined
): Record<string, string> {
  if (!specs) {
    return {};
  }

  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(specs)) {
    const isDuplicate = TOP_LEVEL_SPEC_KEY_PATTERNS.some((pattern) =>
      pattern.test(key)
    );
    if (!isDuplicate) {
      filtered[key] = value;
    }
  }
  return filtered;
}

/**
 * Generates a deterministic lowercase slug ID from a spacecraft name.
 */
export function generateSpacecraftId(name: string): string {
  const slug = slugify(name);

  if (!slug) {
    throw new Error(`Cannot generate spacecraft ID from empty name: "${name}"`);
  }

  return slug;
}

/**
 * Normalizes ISRO launch dates (DD-MM-YYYY, Month DD YYYY, ISO, etc.) into ISO YYYY-MM-DD and year.
 */
export function normalizeDate(
  rawDate: string | null | undefined
): { isoDate: string | null; year: number | null } {
  const cleaned = cleanNullableText(rawDate);
  if (!cleaned) {
    return { isoDate: null, year: null };
  }

  const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const isoDate = buildValidIsoDate(year, month, day);
    return { isoDate, year: isoDate ? year : null };
  }

  const ymdMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const isoDate = buildValidIsoDate(year, month, day);
    return { isoDate, year: isoDate ? year : null };
  }

  const mdyTextMatch = cleaned.match(
    /^([A-Za-z]+)\s+(\d{1,2}),?\s*(\d{4})$/
  );
  if (mdyTextMatch) {
    const month = MONTH_MAP[mdyTextMatch[1]!.toLowerCase()];
    const day = Number(mdyTextMatch[2]);
    const year = Number(mdyTextMatch[3]);
    if (month) {
      const isoDate = buildValidIsoDate(year, month, day);
      return { isoDate, year: isoDate ? year : null };
    }
  }

  const dmyTextMatch = cleaned.match(
    /^(\d{1,2})\s+([A-Za-z]+),?\s*(\d{4})$/
  );
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const month = MONTH_MAP[dmyTextMatch[2]!.toLowerCase()];
    const year = Number(dmyTextMatch[3]);
    if (month) {
      const isoDate = buildValidIsoDate(year, month, day);
      return { isoDate, year: isoDate ? year : null };
    }
  }

  const yearOnlyMatch = cleaned.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearOnlyMatch) {
    return { isoDate: null, year: Number(yearOnlyMatch[1]) };
  }

  return { isoDate: null, year: null };
}

/**
 * Extracts a numeric mass in kilograms when unambiguous (single measurement or explicit Total).
 */
export function parseMassKg(rawMass: string | null | undefined): number | null {
  const cleaned = cleanNullableText(rawMass);
  if (!cleaned) {
    return null;
  }

  const totalMatch = cleaned.match(
    /total\s*[:\-]?\s*~?\s*([\d,]+(?:\.\d+)?)\s*kg/i
  );
  if (totalMatch) {
    const parsed = Number(totalMatch[1]!.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  const matches = Array.from(
    cleaned.matchAll(/([\d,]+(?:\.\d+)?)\s*kg\b/gi)
  );
  if (matches.length === 1) {
    const parsed = Number(matches[0]![1]!.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Extracts a numeric power value in watts when unambiguous (single W or kW measurement).
 */
export function parsePowerWatts(rawPower: string | null | undefined): number | null {
  const cleaned = cleanNullableText(rawPower);
  if (!cleaned) {
    return null;
  }

  const matches = Array.from(
    cleaned.matchAll(/([\d,]+(?:\.\d+)?)\s*(kW|Watts?|W)\b/gi)
  );
  if (matches.length !== 1) {
    return null;
  }

  const rawValue = Number(matches[0]![1]!.replace(/,/g, ''));
  if (!Number.isFinite(rawValue)) {
    return null;
  }

  const unit = matches[0]![2]!.toLowerCase();
  return unit === 'kw' ? Math.round(rawValue * 1000 * 1000) / 1000 : rawValue;
}

/**
 * Standardizes common ISRO mission status capitalization without altering qualifier meaning.
 */
export function normalizeMissionStatus(
  rawStatus: string | null | undefined
): string | null {
  const cleaned = cleanNullableText(rawStatus);
  if (!cleaned) {
    return null;
  }

  const lower = cleaned.toLowerCase();
  if (lower === 'operational') {
    return 'Operational';
  }
  if (lower === 'not operational') {
    return 'Not Operational';
  }
  if (lower === 'launch unsuccessful') {
    return 'Launch Unsuccessful';
  }

  return cleanText(cleaned);
}

/**
 * Merges a listing table row and its optional parsed detail page into a normalized SpacecraftMission.
 */
export function normalizeSpacecraftMission(
  row: ListingSpacecraftRow,
  detail: ParsedDetailPage | undefined,
  listingUrl: string
): SpacecraftMission {
  const primaryDate = normalizeDate(row.launchDateRaw);
  const fallbackDate = normalizeDate(detail?.launchDateRaw);

  const launchDate = primaryDate.isoDate ?? fallbackDate.isoDate;
  const launchYear = primaryDate.year ?? fallbackDate.year;

  const launchMass = cleanNullableText(detail?.launchMass);

  return {
    id: generateSpacecraftId(row.name),
    name: cleanText(row.name),
    category: cleanNullableText(row.category) ?? cleanNullableText(detail?.category),
    description: cleanNullableText(detail?.description),
    launchDate,
    launchDateRaw:
      cleanNullableText(row.launchDateRaw) ??
      cleanNullableText(detail?.launchDateRaw),
    launchYear,
    launchVehicle:
      cleanNullableText(row.launchVehicle) ??
      cleanNullableText(detail?.launchVehicle),
    launchLocation: cleanNullableText(detail?.launchLocation),
    missionLife: cleanNullableText(detail?.missionLife),
    missionStatus: normalizeMissionStatus(row.statusRaw),
    launchMass,
    launchMassKg: parseMassKg(launchMass),
    powerWatts: parsePowerWatts(detail?.power),
    payloads: detail?.payloads ?? [],
    orbit: {
      summary: cleanNullableText(detail?.orbitSummary),
      type: cleanNullableText(detail?.orbitType),
      inclination: cleanNullableText(detail?.inclination),
    },
    images: detail?.images ?? [],
    specifications: stripDuplicateSpecifications(detail?.specifications),
    sourceUrl: row.detailUrl ?? listingUrl,
    listingUrl,
  };
}
