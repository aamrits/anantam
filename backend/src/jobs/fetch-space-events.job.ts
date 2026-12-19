import path from 'node:path';
import type {
  EclipseDataset,
  GeomagneticStormDataset,
  MeteorShowerDataset,
} from '../schemas/space-events.schema';
import {
  IMO_CALENDAR_URL,
  parseImoMeteorShowers,
} from '../scrapers/imo-meteor-showers.parser';
import {
  NASA_FUTURE_ECLIPSES_URL,
  parseNasaSolarEclipses,
} from '../scrapers/nasa-eclipses.parser';
import {
  NOAA_FORECAST_TEXT_URL,
  parseNoaaGeomagneticForecast,
} from '../scrapers/noaa-geomagnetic.parser';
import {
  runFetchAndSaveJob,
  type RunFetchAndSaveJobOptions,
} from './fetch-job.utils';

export type RunSpaceEventJobOptions<T extends { fetchedAt: string }> =
  RunFetchAndSaveJobOptions<T>;

export const runSpaceEventFetchJob = runFetchAndSaveJob;

export async function runFetchGeomagneticStormsJob(params: {
  processedDir: string;
  fetchText: (url: string) => Promise<string>;
  now?: () => Date;
}): Promise<{ dataset: GeomagneticStormDataset; changed: boolean }> {
  return runSpaceEventFetchJob({
    sourceUrl: NOAA_FORECAST_TEXT_URL,
    outputFilePath: path.join(params.processedDir, 'geomagnetic-storms.json'),
    fetchText: params.fetchText,
    parse: parseNoaaGeomagneticForecast,
    now: params.now,
  });
}

export async function runFetchMeteorShowersJob(params: {
  processedDir: string;
  fetchText: (url: string) => Promise<string>;
  now?: () => Date;
}): Promise<{ dataset: MeteorShowerDataset; changed: boolean }> {
  return runSpaceEventFetchJob({
    sourceUrl: IMO_CALENDAR_URL,
    outputFilePath: path.join(params.processedDir, 'meteor-showers.json'),
    fetchText: params.fetchText,
    parse: (raw, fetchedAt) => parseImoMeteorShowers(raw, fetchedAt),
    now: params.now,
  });
}

export async function runFetchEclipsesJob(params: {
  processedDir: string;
  fetchText: (url: string) => Promise<string>;
  now?: () => Date;
}): Promise<{ dataset: EclipseDataset; changed: boolean }> {
  return runSpaceEventFetchJob({
    sourceUrl: NASA_FUTURE_ECLIPSES_URL,
    outputFilePath: path.join(params.processedDir, 'eclipses.json'),
    fetchText: params.fetchText,
    parse: (raw, fetchedAt) => parseNasaSolarEclipses(raw, fetchedAt),
    now: params.now,
  });
}
