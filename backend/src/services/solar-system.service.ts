import path from 'node:path';
import {
  solarSystemBodiesDatasetSchema,
  solarSystemBodySchema,
  solarSystemFactsDatasetSchema,
  solarSystemOverridesSchema,
  type SolarSystemBodiesDataset,
  type SolarSystemBodiesQueryParams,
  type SolarSystemBody,
  type SolarSystemFact,
  type SolarSystemFactsDataset,
  type SolarSystemFactsQueryParams,
} from '../schemas/solar-system.schema';
import { NotFoundError, ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

/**
 * Serves curated Solar System bodies and facts from an in-memory cache loaded once at startup.
 */
export class SolarSystemService {
  private readonly bodiesFilePath: string;
  private readonly factsFilePath: string;
  private readonly overridesFilePath: string;

  private cachedBodies: SolarSystemBodiesDataset | null = null;
  private bodiesById = new Map<string, SolarSystemBody>();
  private bodiesHash: string | null = null;

  private cachedFacts: SolarSystemFactsDataset | null = null;
  private factsHash: string | null = null;

  constructor(paths: { processedDir: string; overridesDir: string }) {
    this.bodiesFilePath = path.join(
      paths.processedDir,
      'solar-system-bodies.json'
    );
    this.factsFilePath = path.join(
      paths.processedDir,
      'solar-system-facts.json'
    );
    this.overridesFilePath = path.join(
      paths.overridesDir,
      'solar-system-overrides.json'
    );
  }

  public async initialize(): Promise<{ bodies: boolean; facts: boolean }> {
    const [rawBodies, rawOverrides, rawFacts] = await Promise.all([
      readJsonIfExists<unknown>(this.bodiesFilePath),
      readJsonIfExists<unknown>(this.overridesFilePath),
      readJsonIfExists<unknown>(this.factsFilePath),
    ]);
    const overrides = rawOverrides
      ? solarSystemOverridesSchema.parse(rawOverrides)
      : {};

    if (rawBodies !== null) {
      const parsedBodies = solarSystemBodiesDatasetSchema.parse(rawBodies);
      const mergedBodies = parsedBodies.bodies.map((body) => {
        const override = overrides.bodies?.[body.id];
        if (!override) {
          return body;
        }
        return solarSystemBodySchema.parse({
          ...body,
          ...override,
          id: body.id,
        });
      });

      const dataset: SolarSystemBodiesDataset = {
        ...parsedBodies,
        totalRecords: mergedBodies.length,
        bodies: mergedBodies,
      };

      this.cachedBodies = dataset;
      this.bodiesById = new Map(mergedBodies.map((b) => [b.id, b]));
      this.bodiesHash = hashJson(dataset);
    } else {
      this.cachedBodies = null;
      this.bodiesById.clear();
      this.bodiesHash = null;
    }

    if (rawFacts !== null) {
      const parsedFacts = solarSystemFactsDatasetSchema.parse(rawFacts);
      this.cachedFacts = parsedFacts;
      this.factsHash = hashJson(parsedFacts);
    } else {
      this.cachedFacts = null;
      this.factsHash = null;
    }

    return {
      bodies: this.cachedBodies !== null,
      facts: this.cachedFacts !== null,
    };
  }

  public computeBodiesEtag(query: SolarSystemBodiesQueryParams): string {
    if (!this.bodiesHash) {
      throw new ServiceUnavailableError(
        'Solar System bodies dataset is not loaded.',
        'SOLAR_SYSTEM_BODIES_UNAVAILABLE'
      );
    }
    return formatEtag(hashJson({ h: this.bodiesHash, query }));
  }

  public computeBodyEtag(id: string): string {
    if (!this.bodiesHash) {
      throw new ServiceUnavailableError(
        'Solar System bodies dataset is not loaded.',
        'SOLAR_SYSTEM_BODIES_UNAVAILABLE'
      );
    }
    return formatEtag(hashJson({ h: this.bodiesHash, id: id.toLowerCase() }));
  }

  public computeFactsEtag(query: SolarSystemFactsQueryParams): string {
    if (!this.factsHash) {
      throw new ServiceUnavailableError(
        'Solar System facts dataset is not loaded.',
        'SOLAR_SYSTEM_FACTS_UNAVAILABLE'
      );
    }
    return formatEtag(hashJson({ h: this.factsHash, query }));
  }

  public listBodies(
    query: SolarSystemBodiesQueryParams,
    precomputedEtag?: string
  ): {
    response: SolarSystemBodiesDataset;
    etag: string;
  } {
    if (!this.cachedBodies) {
      throw new ServiceUnavailableError(
        'Solar System bodies dataset is not loaded.',
        'SOLAR_SYSTEM_BODIES_UNAVAILABLE'
      );
    }

    const parentLower = query.parentBodyId?.toLowerCase();
    const filtered = this.cachedBodies.bodies.filter((body) => {
      if (query.type !== undefined && body.type !== query.type) {
        return false;
      }
      if (
        parentLower !== undefined &&
        (body.parentBodyId?.toLowerCase() ?? '') !== parentLower
      ) {
        return false;
      }
      return true;
    });

    return {
      etag: precomputedEtag ?? this.computeBodiesEtag(query),
      response: {
        ...this.cachedBodies,
        totalRecords: filtered.length,
        bodies: filtered,
      },
    };
  }

  public getBodyById(id: string): {
    body: SolarSystemBody;
    etag: string;
  } {
    if (!this.cachedBodies) {
      throw new ServiceUnavailableError(
        'Solar System bodies dataset is not loaded.',
        'SOLAR_SYSTEM_BODIES_UNAVAILABLE'
      );
    }

    const normalizedId = id.trim().toLowerCase();
    const body = this.bodiesById.get(normalizedId);
    if (!body) {
      throw new NotFoundError(`Solar System body "${id}" not found`);
    }

    return {
      body,
      etag: this.computeBodyEtag(normalizedId),
    };
  }

  public listFacts(
    query: SolarSystemFactsQueryParams,
    precomputedEtag?: string
  ): {
    response: SolarSystemFactsDataset;
    etag: string;
  } {
    if (!this.cachedFacts) {
      throw new ServiceUnavailableError(
        'Solar System facts dataset is not loaded.',
        'SOLAR_SYSTEM_FACTS_UNAVAILABLE'
      );
    }

    const bodyLower = query.bodyId?.toLowerCase();
    const categoryLower = query.category?.toLowerCase();

    const filtered: SolarSystemFact[] = this.cachedFacts.facts.filter((fact) => {
      if (
        bodyLower !== undefined &&
        (fact.bodyId?.toLowerCase() ?? '') !== bodyLower
      ) {
        return false;
      }
      if (
        categoryLower !== undefined &&
        fact.category.toLowerCase() !== categoryLower
      ) {
        return false;
      }
      return true;
    });

    return {
      etag: precomputedEtag ?? this.computeFactsEtag(query),
      response: {
        ...this.cachedFacts,
        totalRecords: filtered.length,
        facts: filtered,
      },
    };
  }
}
