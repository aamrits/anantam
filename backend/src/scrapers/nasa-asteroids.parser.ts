import { EXTERNAL_SOURCES } from '../config/sources';
import {
  asteroidsReportSchema,
  nasaNeoWsFeedSchema,
  type AsteroidItem,
  type AsteroidsReport,
  type AsteroidsSummary,
  type NasaNeoObject,
} from '../schemas/asteroid.schema';
import { formatZodIssues } from '../schemas/common';

/**
 * Trims surrounding parentheses from an asteroid name (e.g. "(2024 AB1)" -> "2024 AB1").
 */
export function cleanAsteroidName(rawName: string): string {
  return rawName.trim().replace(/^\((.*)\)$/, '$1').trim();
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function pickCloseApproachEntry(neo: NasaNeoObject, dateUtc: string) {
  return (
    neo.close_approach_data.find(
      (entry) => entry.close_approach_date === dateUtc
    ) ?? neo.close_approach_data[0]!
  );
}

/**
 * Transforms a validated NASA NeoWs feed response for a single UTC date into an AsteroidsReport.
 */
export function buildAsteroidsReport(
  rawFeed: unknown,
  dateUtc: string,
  fetchedAtIso: string
): AsteroidsReport {
  const parsedFeed = nasaNeoWsFeedSchema.safeParse(rawFeed);
  if (!parsedFeed.success) {
    throw new Error(
      `Unexpected NASA NeoWs response shape: ${formatZodIssues(parsedFeed.error, 8)}`
    );
  }

  const dayObjects = parsedFeed.data.near_earth_objects[dateUtc] ?? [];

  const asteroids: AsteroidItem[] = dayObjects.map((neo) => {
    const minM = neo.estimated_diameter.meters.estimated_diameter_min;
    const maxM = neo.estimated_diameter.meters.estimated_diameter_max;
    const diameterM = roundTo((minM + maxM) / 2, 1);

    const approach = pickCloseApproachEntry(neo, dateUtc);
    const distanceLunar = roundTo(Number(approach.miss_distance.lunar), 2);
    const vsMoon = distanceLunar < 1 ? 'closer' : 'farther';

    return {
      name: cleanAsteroidName(neo.name),
      diameterM,
      distanceLunar,
      hazardous: neo.is_potentially_hazardous_asteroid,
      vsMoon,
    };
  });

  asteroids.sort((a, b) => a.distanceLunar - b.distanceLunar);

  const summary: AsteroidsSummary = {
    count: asteroids.length,
    hazardousCount: asteroids.filter((a) => a.hazardous).length,
    closerThanMoonCount: asteroids.filter((a) => a.vsMoon === 'closer').length,
    closest:
      asteroids.length > 0
        ? {
            name: asteroids[0]!.name,
            distanceLunar: asteroids[0]!.distanceLunar,
          }
        : null,
  };

  return asteroidsReportSchema.parse({
    schemaVersion: 1,
    source: 'NASA NeoWs',
    sourceUrl: EXTERNAL_SOURCES.nasa.neowsSourceUrl,
    date: dateUtc,
    fetchedAt: fetchedAtIso,
    summary,
    asteroids,
  });
}
