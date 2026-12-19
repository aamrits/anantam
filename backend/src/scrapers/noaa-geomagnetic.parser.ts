import { EXTERNAL_SOURCES } from '../config/sources';
import {
  geomagneticStormDatasetSchema,
  type GeomagneticForecastDay,
  type GeomagneticStormDataset,
  type StormSeverity,
} from '../schemas/space-events.schema';
import { cleanText } from '../utils/text';

export const NOAA_FORECAST_PAGE_URL = EXTERNAL_SOURCES.noaa.forecastPageUrl;
export const NOAA_FORECAST_TEXT_URL = EXTERNAL_SOURCES.noaa.forecastTextUrl;

/**
 * Classifies geomagnetic storm severity using Kp > 5 for major storms and NOAA rationale text.
 */
export function classifyGeomagneticStorm(
  maxExpectedKp: number,
  rationale: string
): StormSeverity {
  if (maxExpectedKp > 5) {
    return 'major';
  }

  const lower = rationale.toLowerCase();
  const hasNoStormNegation =
    /no\s+g1\s*\(minor\)\s+or\s+greater\s+geomagnetic\s+storms\s+are\s+expected/i.test(
      lower
    );

  if (
    !hasNoStormNegation &&
    (/\bg[2-5]\b/i.test(lower) || /\bmajor\b|\bstrong\b|\bsevere\b|\bextreme\b/i.test(lower))
  ) {
    return 'major';
  }

  if (
    maxExpectedKp >= 4.67 ||
    (!hasNoStormNegation && /\bg1\b|\bminor\b/i.test(lower))
  ) {
    return 'minor';
  }

  return 'none';
}

/**
 * Parses NOAA SWPC 3-day-forecast.txt Section A (Geomagnetic Activity) into a validated dataset.
 */
export function parseNoaaGeomagneticForecast(
  rawText: string,
  fetchedAtIso: string
): GeomagneticStormDataset {
  const issuedMatch = rawText.match(/^:Issued:\s*(.+)$/m);
  const issuedAt = cleanText(issuedMatch?.[1]);
  if (!issuedAt) {
    throw new Error('Missing ":Issued:" timestamp in NOAA 3-day forecast');
  }

  const sectionAMatch = rawText.match(
    /A\.\s*NOAA Geomagnetic Activity Observation and Forecast([\s\S]*?)(?:\nB\.\s*NOAA Solar Radiation|$)/i
  );
  if (!sectionAMatch) {
    throw new Error('Missing Section A (Geomagnetic Activity) in NOAA forecast');
  }
  const sectionA = sectionAMatch[1]!;

  const observedMatch = sectionA.match(
    /greatest observed 3 hr Kp[^.\n]*?\bwas\s+(\d+(?:\.\d+)?)/i
  );
  const maxObservedKp = observedMatch ? Number(observedMatch[1]) : null;

  const expectedMatch = sectionA.match(
    /greatest expected 3 hr Kp[^.\n]*?\bis\s+(\d+(?:\.\d+)?)/i
  );

  // Parse the 3-day Kp breakdown table (header row of 3 dates + 8 slot rows)
  const lines = sectionA.split(/\r?\n/);
  const dateHeaderLineIdx = lines.findIndex((line) =>
    /^\s*[A-Z][a-z]{2}\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{1,2}\s*$/.test(
      line
    )
  );

  const forecastDays: GeomagneticForecastDay[] = [];
  if (dateHeaderLineIdx !== -1) {
    const dateLabels =
      lines[dateHeaderLineIdx]!.match(/[A-Z][a-z]{2}\s+\d{1,2}/g) ?? [];
    const dayMaxes = dateLabels.map(() => 0);

    for (let i = dateHeaderLineIdx + 1; i < lines.length; i += 1) {
      const slotMatch = lines[i]!.match(
        /^\s*\d{2}-\d{2}UT\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/
      );
      if (!slotMatch) {
        if (lines[i]!.trim().startsWith('Rationale:')) {
          break;
        }
        continue;
      }
      for (let d = 0; d < Math.min(3, dayMaxes.length); d += 1) {
        const val = Number(slotMatch[d + 1]);
        if (Number.isFinite(val) && val > dayMaxes[d]!) {
          dayMaxes[d] = val;
        }
      }
    }

    dateLabels.forEach((dateLabel, idx) => {
      forecastDays.push({
        dateLabel: cleanText(dateLabel),
        maxKp: dayMaxes[idx] ?? 0,
      });
    });
  }

  const maxExpectedKp = expectedMatch
    ? Number(expectedMatch[1])
    : Math.max(0, ...forecastDays.map((d) => d.maxKp));

  if (!Number.isFinite(maxExpectedKp) || forecastDays.length === 0) {
    throw new Error('Could not parse Kp forecast values from NOAA Section A');
  }

  const rationaleMatch = sectionA.match(/Rationale:\s*([\s\S]+)$/i);
  const rationale = cleanText(rationaleMatch?.[1]);
  if (!rationale) {
    throw new Error('Missing Rationale section in NOAA Geomagnetic Activity');
  }

  const stormSeverity = classifyGeomagneticStorm(maxExpectedKp, rationale);

  return geomagneticStormDatasetSchema.parse({
    schemaVersion: 1,
    type: 'geomagnetic-storm',
    source: 'NOAA Space Weather Prediction Center',
    sourceUrl: NOAA_FORECAST_PAGE_URL,
    feedUrl: NOAA_FORECAST_TEXT_URL,
    issuedAt,
    fetchedAt: fetchedAtIso,
    maxObservedKp,
    maxExpectedKp,
    stormSeverity,
    rationale,
    forecastDays,
  });
}
