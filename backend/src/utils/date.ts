import { cleanNullableText } from './text';

export const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function getUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildValidIsoDate(
  year: number,
  month: number,
  day: number
): string | null {
  if (
    year < 1950 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function parseMonthDayYearDate(
  rawDate: string | null | undefined
): { isoDate: string; year: number } | null {
  const cleaned = cleanNullableText(rawDate);
  if (!cleaned) {
    return null;
  }

  const mdyMatch = cleaned.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s*(\d{4})$/);
  if (!mdyMatch) {
    return null;
  }

  const month = MONTH_MAP[mdyMatch[1]!.toLowerCase()];
  if (!month) {
    return null;
  }

  const day = Number(mdyMatch[2]);
  const year = Number(mdyMatch[3]);
  const isoDate = buildValidIsoDate(year, month, day);
  return isoDate ? { isoDate, year } : null;
}
