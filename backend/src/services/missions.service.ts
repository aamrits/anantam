import {
  DatasetNotFoundError,
  type MissionsRepository,
} from '../repositories/missions.repository';
import type { MissionApiItem, MissionsListResponse } from '../schemas/api.types';
import type { IsroMissionsDataset, SpacecraftMission } from '../schemas/mission.types';
import { ServiceUnavailableError } from '../utils/errors';
import { formatEtag, hashJson } from '../utils/http';
import type { MissionsQueryParams } from '../schemas/missions-query.schema';

function toMissionApiItem(mission: SpacecraftMission): MissionApiItem {
  return {
    id: mission.id,
    name: mission.name,
    category: mission.category,
    description: mission.description,
    launchDate: mission.launchDate,
    launchYear: mission.launchYear,
    launchVehicle: mission.launchVehicle,
    launchLocation: mission.launchLocation,
    missionLife: mission.missionLife,
    missionStatus: mission.missionStatus,
    launchMass: mission.launchMass,
    launchMassKg: mission.launchMassKg,
    powerWatts: mission.powerWatts,
    payloads: mission.payloads,
    orbit: mission.orbit,
    images: mission.images,
    specifications: mission.specifications,
    sourceUrl: mission.sourceUrl,
    ...(mission.additionalDescription !== undefined
      ? { additionalDescription: mission.additionalDescription }
      : {}),
  };
}

function buildCanonicalQueryKey(query: MissionsQueryParams): string {
  return JSON.stringify({
    search: query.search?.toLowerCase() ?? null,
    category: query.category?.toLowerCase() ?? null,
    launchYear: query.launchYear ?? null,
    status: query.status?.toLowerCase() ?? null,
    page: query.page,
    limit: query.limit,
  });
}

export class MissionsService {
  private readonly repository: MissionsRepository;
  private cachedDataset: IsroMissionsDataset | null = null;
  private cachedItems: MissionApiItem[] = [];
  private datasetHash: string | null = null;

  constructor(repository: MissionsRepository) {
    this.repository = repository;
  }

  /**
   * Loads the merged missions dataset into memory.
   * Returns false if the dataset file does not exist yet; throws on invalid data.
   */
  public async initialize(): Promise<boolean> {
    let merged: IsroMissionsDataset;
    try {
      merged = await this.repository.getDataset();
    } catch (error) {
      if (error instanceof DatasetNotFoundError) {
        this.cachedDataset = null;
        this.cachedItems = [];
        this.datasetHash = null;
        return false;
      }
      throw error;
    }

    const items = merged.missions.map(toMissionApiItem);
    const hash = hashJson({ fetchedAt: merged.fetchedAt, items });

    this.cachedDataset = merged;
    this.cachedItems = items;
    this.datasetHash = hash;
    return true;
  }

  public isLoaded(): boolean {
    return this.cachedDataset !== null && this.datasetHash !== null;
  }

  public computeEtag(query: MissionsQueryParams): string {
    if (!this.datasetHash) {
      throw new ServiceUnavailableError(
        'Missions dataset is not loaded yet',
        'DATASET_UNAVAILABLE'
      );
    }

    return formatEtag(
      hashJson(`${this.datasetHash}:${buildCanonicalQueryKey(query)}`)
    );
  }

  public listMissions(
    query: MissionsQueryParams,
    precomputedEtag?: string
  ): {
    response: MissionsListResponse;
    etag: string;
  } {
    if (!this.cachedDataset || !this.datasetHash) {
      throw new ServiceUnavailableError(
        'Missions dataset is not loaded yet',
        'DATASET_UNAVAILABLE'
      );
    }

    const searchLower = query.search?.toLowerCase();
    const categoryLower = query.category?.toLowerCase();
    const statusLower = query.status?.toLowerCase();

    const filtered = this.cachedItems.filter((item) => {
      if (searchLower && !item.name.toLowerCase().includes(searchLower)) {
        return false;
      }
      if (
        categoryLower &&
        (item.category?.toLowerCase() ?? '') !== categoryLower
      ) {
        return false;
      }
      if (
        query.launchYear !== undefined &&
        item.launchYear !== query.launchYear
      ) {
        return false;
      }
      if (
        statusLower &&
        (item.missionStatus?.toLowerCase() ?? '') !== statusLower
      ) {
        return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);
    const offset = (query.page - 1) * query.limit;
    const pagedData = filtered.slice(offset, offset + query.limit);

    return {
      etag: precomputedEtag ?? this.computeEtag(query),
      response: {
        data: pagedData,
        meta: {
          total,
          page: query.page,
          limit: query.limit,
          totalPages,
          lastUpdated: this.cachedDataset.fetchedAt,
        },
      },
    };
  }
}
