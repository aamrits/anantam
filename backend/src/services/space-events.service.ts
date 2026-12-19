import path from 'node:path';
import {
  eclipseDatasetSchema,
  geomagneticStormDatasetSchema,
  meteorShowerDatasetSchema,
  type EclipseDataset,
  type GeomagneticStormApiResponse,
  type GeomagneticStormDataset,
  type MeteorShowerDataset,
  type SpaceEventType,
} from '../schemas/space-events.schema';
import { getUtcDateString } from '../utils/date';
import { ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

export type SpaceEventsResponse =
  | GeomagneticStormApiResponse
  | MeteorShowerDataset
  | EclipseDataset;

interface CachedEntry<T> {
  data: T;
  hash: string;
}

export class SpaceEventsService {
  private readonly processedDir: string;
  private readonly now: () => Date;

  private geomagnetic: CachedEntry<GeomagneticStormDataset> | null = null;
  private meteorShowers: CachedEntry<MeteorShowerDataset> | null = null;
  private eclipses: CachedEntry<EclipseDataset> | null = null;

  constructor(processedDir: string, now: () => Date = () => new Date()) {
    this.processedDir = processedDir;
    this.now = now;
  }

  public async initialize(): Promise<{
    geomagnetic: boolean;
    meteorShowers: boolean;
    eclipses: boolean;
  }> {
    const [rawGeo, rawMeteors, rawEclipses] = await Promise.all([
      readJsonIfExists<unknown>(
        path.join(this.processedDir, 'geomagnetic-storms.json')
      ),
      readJsonIfExists<unknown>(
        path.join(this.processedDir, 'meteor-showers.json')
      ),
      readJsonIfExists<unknown>(path.join(this.processedDir, 'eclipses.json')),
    ]);

    if (rawGeo !== null) {
      const data = geomagneticStormDatasetSchema.parse(rawGeo);
      this.geomagnetic = { data, hash: hashJson(data) };
    } else {
      this.geomagnetic = null;
    }

    if (rawMeteors !== null) {
      const data = meteorShowerDatasetSchema.parse(rawMeteors);
      this.meteorShowers = { data, hash: hashJson(data) };
    } else {
      this.meteorShowers = null;
    }

    if (rawEclipses !== null) {
      const data = eclipseDatasetSchema.parse(rawEclipses);
      this.eclipses = { data, hash: hashJson(data) };
    } else {
      this.eclipses = null;
    }

    return {
      geomagnetic: this.geomagnetic !== null,
      meteorShowers: this.meteorShowers !== null,
      eclipses: this.eclipses !== null,
    };
  }

  public getCacheControl(type: SpaceEventType): string {
    return type === 'geomagnetic-storm'
      ? 'public, s-maxage=1800, stale-while-revalidate=86400'
      : 'public, s-maxage=86400, stale-while-revalidate=604800';
  }

  public computeEtag(type: SpaceEventType): string {
    if (type === 'geomagnetic-storm') {
      if (!this.geomagnetic) {
        throw new ServiceUnavailableError(
          'Geomagnetic storm dataset is not loaded yet. Run npm run fetch:geomagnetic-storms first.',
          'SPACE_EVENTS_DATASET_UNAVAILABLE'
        );
      }
      const todayUtc = getUtcDateString(this.now());
      const stale = this.geomagnetic.data.fetchedAt.slice(0, 10) < todayUtc;
      return formatEtag(hashJson(`${this.geomagnetic.hash}:${stale}`));
    }

    if (type === 'meteor-shower') {
      if (!this.meteorShowers) {
        throw new ServiceUnavailableError(
          'Meteor showers dataset is not loaded yet. Run npm run fetch:meteor-showers first.',
          'SPACE_EVENTS_DATASET_UNAVAILABLE'
        );
      }
      return formatEtag(this.meteorShowers.hash);
    }

    if (!this.eclipses) {
      throw new ServiceUnavailableError(
        'Eclipses dataset is not loaded yet. Run npm run fetch:eclipses first.',
        'SPACE_EVENTS_DATASET_UNAVAILABLE'
      );
    }
    return formatEtag(this.eclipses.hash);
  }

  public getEventsByType(
    type: SpaceEventType,
    precomputedEtag?: string
  ): {
    response: SpaceEventsResponse;
    etag: string;
    cacheControl: string;
  } {
    const etag = precomputedEtag ?? this.computeEtag(type);
    const cacheControl = this.getCacheControl(type);

    if (type === 'geomagnetic-storm') {
      const todayUtc = getUtcDateString(this.now());
      const data = this.geomagnetic!.data;
      const stale = data.fetchedAt.slice(0, 10) < todayUtc;
      return {
        etag,
        cacheControl,
        response: { ...data, stale },
      };
    }

    if (type === 'meteor-shower') {
      return {
        etag,
        cacheControl,
        response: this.meteorShowers!.data,
      };
    }

    return {
      etag,
      cacheControl,
      response: this.eclipses!.data,
    };
  }
}
