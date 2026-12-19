import path from 'node:path';
import { EXTERNAL_SOURCES } from '../config/sources';
import {
  telescopeImagesDatasetSchema,
  telescopeOverridesSchema,
  telescopesDatasetSchema,
  type TelescopeImage,
  type TelescopeImagesDataset,
} from '../schemas/telescope.schema';
import {
  DEFAULT_MAX_TELESCOPE_IMAGES,
  mergeAndCapTelescopeImages,
  parseNasaTelescopeImages,
} from '../scrapers/nasa-images.parser';
import { readJsonIfExists, writeJsonAtomic } from '../utils/fs';

export interface RunFetchTelescopeImagesOptions {
  processedDir: string;
  overridesDir: string;
  fetchJson: (url: string) => Promise<unknown>;
  maxImagesPerTelescope?: number;
  now?: () => Date;
}

export interface FetchTelescopeImagesSummary {
  telescopesProcessed: number;
  countsByTelescope: Record<string, number>;
  failedTelescopes: Array<{ id: string; error: string }>;
  changed: boolean;
}

export function buildNasaImagesSearchUrl(
  query: string,
  options: { pageSize?: number; yearStart?: number; titleFilter?: string } = {}
): string {
  const params = new URLSearchParams({
    q: query,
    media_type: 'image',
    page_size: String(options.pageSize ?? 100),
  });
  if (options.titleFilter) {
    params.set('title', options.titleFilter);
  }
  if (options.yearStart !== undefined) {
    params.set('year_start', String(options.yearStart));
  }
  return `${EXTERNAL_SOURCES.nasa.imagesApiSearchUrl}?${params.toString()}`;
}

const TELESCOPE_TITLE_FILTERS: Record<
  string,
  { apiTitle: string; requiredTerms: string[] }
> = {
  hubble: { apiTitle: 'Hubble', requiredTerms: ['hubble'] },
  'james-webb': { apiTitle: 'Webb', requiredTerms: ['webb', 'jwst'] },
  roman: { apiTitle: 'Roman', requiredTerms: ['roman'] },
};

/**
 * Fetches latest non-copyrighted NASA images for each curated telescope and atomically saves telescope-images.json.
 * Never mutates telescopes.json. Preserves previous image file if all fetches fail.
 */
export async function runFetchTelescopeImagesJob(
  options: RunFetchTelescopeImagesOptions
): Promise<{
  dataset: TelescopeImagesDataset;
  summary: FetchTelescopeImagesSummary;
}> {
  const nowDate = (options.now ?? (() => new Date()))();
  const maxImages = Math.min(
    options.maxImagesPerTelescope ?? DEFAULT_MAX_TELESCOPE_IMAGES,
    DEFAULT_MAX_TELESCOPE_IMAGES
  );
  const currentYear = nowDate.getUTCFullYear();

  const telescopesPath = path.join(options.processedDir, 'telescopes.json');
  const imagesPath = path.join(options.processedDir, 'telescope-images.json');
  const overridesPath = path.join(
    options.overridesDir,
    'telescope-overrides.json'
  );

  const rawTelescopes = await readJsonIfExists<unknown>(telescopesPath);
  if (!rawTelescopes) {
    throw new Error(`Telescopes base dataset not found at ${telescopesPath}`);
  }
  const telescopesDataset = telescopesDatasetSchema.parse(rawTelescopes);

  const rawOverrides = await readJsonIfExists<unknown>(overridesPath);
  const overrides = rawOverrides
    ? telescopeOverridesSchema.parse(rawOverrides)
    : {};

  const previousRaw = await readJsonIfExists<unknown>(imagesPath).catch(
    () => null
  );
  const previousParsed = previousRaw
    ? telescopeImagesDatasetSchema.safeParse(previousRaw)
    : null;
  const previousImages = previousParsed?.success
    ? previousParsed.data.imagesByTelescope
    : {};

  const imagesByTelescope: Record<string, TelescopeImage[]> = {};
  const countsByTelescope: Record<string, number> = {};
  const failedTelescopes: Array<{ id: string; error: string }> = [];

  for (const telescope of telescopesDataset.telescopes) {
    const query =
      overrides.telescopes?.[telescope.id]?.imageSearchQuery ??
      telescope.imageSearchQuery;
    const excludedNasaIds = new Set(
      overrides.telescopes?.[telescope.id]?.excludedNasaIds ?? []
    );

    const titleRule = TELESCOPE_TITLE_FILTERS[telescope.id];
    const requiredTitleTerms = titleRule?.requiredTerms ?? [
      telescope.name.split(/\s+/)[0] ?? telescope.id,
    ];
    const apiTitle = titleRule?.apiTitle;

    try {
      // Request recent years with title filtering so popular observatories return relevant latest images
      const recentRaw = await options.fetchJson(
        buildNasaImagesSearchUrl(query, {
          pageSize: 100,
          yearStart: currentYear - 2,
          titleFilter: apiTitle,
        })
      );
      const recentImages = parseNasaTelescopeImages(recentRaw, {
        maxImages,
        excludedNasaIds,
        requiredTitleTerms,
        maxPerTitle: 2,
      });

      let finalImages = recentImages;
      if (recentImages.length < maxImages) {
        const fallbackRaw = await options.fetchJson(
          buildNasaImagesSearchUrl(query, {
            pageSize: 100,
            titleFilter: apiTitle,
          })
        );
        const fallbackImages = parseNasaTelescopeImages(fallbackRaw, {
          maxImages,
          excludedNasaIds,
          requiredTitleTerms,
          maxPerTitle: 2,
        });
        finalImages = mergeAndCapTelescopeImages(
          [recentImages, fallbackImages],
          maxImages
        );
      }

      imagesByTelescope[telescope.id] = finalImages;
      countsByTelescope[telescope.id] = finalImages.length;
    } catch (error) {
      failedTelescopes.push({
        id: telescope.id,
        error: error instanceof Error ? error.message : String(error),
      });
      if (previousImages[telescope.id]) {
        imagesByTelescope[telescope.id] = previousImages[telescope.id]!;
        countsByTelescope[telescope.id] =
          previousImages[telescope.id]!.length;
      }
    }
  }

  if (
    telescopesDataset.telescopes.length > 0 &&
    failedTelescopes.length === telescopesDataset.telescopes.length
  ) {
    throw new Error(
      `All telescope image fetches failed (${failedTelescopes
        .map((f) => `${f.id}: ${f.error}`)
        .join('; ')}); previous dataset preserved.`
    );
  }

  const candidateDataset: TelescopeImagesDataset =
    telescopeImagesDatasetSchema.parse({
      schemaVersion: 1,
      source: 'NASA Image and Video Library',
      sourceUrl: EXTERNAL_SOURCES.nasa.imagesLibraryUrl,
      fetchedAt: nowDate.toISOString(),
      maxImagesPerTelescope: maxImages,
      imagesByTelescope,
    });

  const unchanged =
    previousParsed?.success === true &&
    JSON.stringify(previousParsed.data.imagesByTelescope) ===
      JSON.stringify(candidateDataset.imagesByTelescope);

  if (!unchanged) {
    await writeJsonAtomic(imagesPath, candidateDataset);
  }

  return {
    dataset: candidateDataset,
    summary: {
      telescopesProcessed: telescopesDataset.telescopes.length,
      countsByTelescope,
      failedTelescopes,
      changed: !unchanged,
    },
  };
}
