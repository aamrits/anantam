import path from 'node:path';
import {
  telescopeBaseSchema,
  telescopeImagesDatasetSchema,
  telescopeOverridesSchema,
  telescopesDatasetSchema,
  type TelescopeBase,
  type TelescopeDetailItem,
  type TelescopeImage,
  type TelescopeImagesDataset,
  type TelescopeListItem,
  type TelescopesDataset,
  type TelescopesListResponse,
  type TelescopesQueryParams,
  type TelescopeStatus,
} from '../schemas/telescope.schema';
import { getUtcDateString } from '../utils/date';
import { NotFoundError, ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

const MS_PER_YEAR = 365.2425 * 24 * 60 * 60 * 1000;

/**
 * Derives operating years rounded to 1 decimal from launchDate and endDate (or current UTC date).
 */
export function computeOperatingYears(
  launchDate: string | null,
  endDate: string | null,
  status: TelescopeStatus,
  now: Date
): number | null {
  if (status === 'planned' || !launchDate) {
    return null;
  }

  const startMs = Date.parse(`${launchDate}T00:00:00.000Z`);
  if (!Number.isFinite(startMs)) {
    return null;
  }

  const endMs =
    endDate !== null
      ? Date.parse(`${endDate}T00:00:00.000Z`)
      : now.getTime();

  if (!Number.isFinite(endMs) || endMs < startMs) {
    return 0;
  }

  return Math.round(((endMs - startMs) / MS_PER_YEAR) * 10) / 10;
}

interface CachedTelescope {
  base: TelescopeBase;
  images: TelescopeImage[];
}

/**
 * Serves space telescope details and NASA images from an in-memory cache loaded once at startup.
 */
export class TelescopesService {
  private readonly telescopesFilePath: string;
  private readonly imagesFilePath: string;
  private readonly overridesFilePath: string;
  private readonly now: () => Date;

  private meta: {
    source: string;
    lastReviewed: string;
    imagesFetchedAt: string | null;
  } | null = null;
  private cachedList: CachedTelescope[] = [];
  private cachedById = new Map<string, CachedTelescope>();
  private datasetHash: string | null = null;

  constructor(
    paths: { processedDir: string; overridesDir: string },
    now: () => Date = () => new Date()
  ) {
    this.telescopesFilePath = path.join(paths.processedDir, 'telescopes.json');
    this.imagesFilePath = path.join(
      paths.processedDir,
      'telescope-images.json'
    );
    this.overridesFilePath = path.join(
      paths.overridesDir,
      'telescope-overrides.json'
    );
    this.now = now;
  }

  public async initialize(): Promise<{ telescopes: boolean; images: boolean }> {
    const [rawTelescopes, rawOverrides, rawImages] = await Promise.all([
      readJsonIfExists<unknown>(this.telescopesFilePath),
      readJsonIfExists<unknown>(this.overridesFilePath),
      readJsonIfExists<unknown>(this.imagesFilePath),
    ]);
    if (rawTelescopes === null) {
      this.meta = null;
      this.cachedList = [];
      this.cachedById.clear();
      this.datasetHash = null;
      return { telescopes: false, images: false };
    }

    const baseDataset: TelescopesDataset =
      telescopesDatasetSchema.parse(rawTelescopes);

    const overrides = rawOverrides
      ? telescopeOverridesSchema.parse(rawOverrides)
      : {};

    const imagesDataset: TelescopeImagesDataset | null = rawImages
      ? telescopeImagesDatasetSchema.parse(rawImages)
      : null;

    const merged: CachedTelescope[] = baseDataset.telescopes.map((t) => {
      const override = overrides.telescopes?.[t.id];
      const { excludedNasaIds, ...fieldOverrides } = override ?? {};
      const mergedBase = override
        ? telescopeBaseSchema.parse({ ...t, ...fieldOverrides, id: t.id })
        : t;

      const excluded = new Set(excludedNasaIds ?? []);
      const images = (imagesDataset?.imagesByTelescope[t.id] ?? []).filter(
        (img) => !excluded.has(img.nasaId)
      );

      return { base: mergedBase, images };
    });

    this.meta = {
      source: baseDataset.source,
      lastReviewed: baseDataset.lastReviewed,
      imagesFetchedAt: imagesDataset?.fetchedAt ?? null,
    };
    this.cachedList = merged;
    this.cachedById = new Map(merged.map((entry) => [entry.base.id, entry]));
    this.datasetHash = hashJson({ meta: this.meta, merged });

    return { telescopes: true, images: imagesDataset !== null };
  }

  private ensureLoaded(): void {
    if (!this.meta || !this.datasetHash) {
      throw new ServiceUnavailableError(
        'Telescopes dataset is not loaded yet.',
        'TELESCOPES_DATASET_UNAVAILABLE'
      );
    }
  }

  private buildListItem(entry: CachedTelescope): TelescopeListItem {
    const { imageSearchQuery: _ignored, ...publicFields } = entry.base;
    return {
      ...publicFields,
      operatingYears: computeOperatingYears(
        entry.base.launchDate,
        entry.base.endDate,
        entry.base.status,
        this.now()
      ),
      imageCount: entry.images.length,
      featuredImage: entry.images[0] ?? null,
    };
  }

  private buildDetailItem(entry: CachedTelescope): TelescopeDetailItem {
    const { featuredImage: _ignored, ...listItem } = this.buildListItem(entry);
    return {
      ...listItem,
      images: entry.images,
      imagesFetchedAt: this.meta?.imagesFetchedAt ?? null,
    };
  }

  public computeListEtag(query: TelescopesQueryParams): string {
    this.ensureLoaded();
    const todayUtc = getUtcDateString(this.now());
    return formatEtag(hashJson({ h: this.datasetHash, query, todayUtc }));
  }

  public computeDetailEtag(id: string): string {
    this.ensureLoaded();
    const todayUtc = getUtcDateString(this.now());
    return formatEtag(
      hashJson({ h: this.datasetHash, id: id.toLowerCase(), todayUtc })
    );
  }

  public listTelescopes(
    query: TelescopesQueryParams,
    precomputedEtag?: string
  ): {
    response: TelescopesListResponse;
    etag: string;
  } {
    this.ensureLoaded();

    const agencyLower = query.agency?.toLowerCase();
    const wavelengthLower = query.wavelength?.toLowerCase();

    const filtered = this.cachedList.filter(({ base }) => {
      if (query.status !== undefined && base.status !== query.status) {
        return false;
      }
      if (
        agencyLower !== undefined &&
        !base.agency.some((a) => a.toLowerCase() === agencyLower)
      ) {
        return false;
      }
      if (
        wavelengthLower !== undefined &&
        !base.wavelength.some((w) => w.toLowerCase().includes(wavelengthLower))
      ) {
        return false;
      }
      return true;
    });

    const items = filtered.map((entry) => this.buildListItem(entry));

    return {
      etag: precomputedEtag ?? this.computeListEtag(query),
      response: {
        schemaVersion: 1,
        source: this.meta!.source,
        imagesFetchedAt: this.meta!.imagesFetchedAt,
        lastReviewed: this.meta!.lastReviewed,
        totalRecords: items.length,
        telescopes: items,
      },
    };
  }

  public getTelescopeById(id: string): {
    telescope: TelescopeDetailItem;
    etag: string;
  } {
    this.ensureLoaded();

    const normalizedId = id.trim().toLowerCase();
    const entry = this.cachedById.get(normalizedId);
    if (!entry) {
      throw new NotFoundError(`Telescope "${id}" not found`);
    }

    return {
      telescope: this.buildDetailItem(entry),
      etag: this.computeDetailEtag(normalizedId),
    };
  }
}
