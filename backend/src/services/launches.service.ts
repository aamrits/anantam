import path from 'node:path';
import {
  isroLaunchesDatasetSchema,
  type IsroLaunch,
  type IsroLaunchesDataset,
  type LaunchesQueryParams,
} from '../schemas/launch.schema';
import { ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

function buildCanonicalQueryKey(query: LaunchesQueryParams): string {
  return JSON.stringify({
    vehicle: query.vehicle?.toLowerCase() ?? null,
    year: query.year ?? null,
    outcome: query.outcome ?? null,
  });
}

export class LaunchesService {
  private readonly filePath: string;
  private cachedDataset: IsroLaunchesDataset | null = null;
  private datasetHash: string | null = null;

  constructor(processedDir: string) {
    this.filePath = path.join(processedDir, 'isro-launches.json');
  }

  /**
   * Loads isro-launches.json into memory once at startup.
   * Returns false if the file does not exist yet.
   */
  public async initialize(): Promise<boolean> {
    const raw = await readJsonIfExists<unknown>(this.filePath);
    if (raw === null) {
      this.cachedDataset = null;
      this.datasetHash = null;
      return false;
    }

    const parsed = isroLaunchesDatasetSchema.parse(raw);
    const hash = hashJson(parsed);

    this.cachedDataset = parsed;
    this.datasetHash = hash;
    return true;
  }

  public computeEtag(query: LaunchesQueryParams): string {
    if (!this.datasetHash) {
      throw new ServiceUnavailableError(
        'Launches dataset is not loaded yet. Run npm run fetch:launches first.',
        'LAUNCHES_DATASET_UNAVAILABLE'
      );
    }

    return formatEtag(
      hashJson(`${this.datasetHash}:${buildCanonicalQueryKey(query)}`)
    );
  }

  public listLaunches(
    query: LaunchesQueryParams,
    precomputedEtag?: string
  ): {
    response: IsroLaunchesDataset;
    etag: string;
  } {
    if (!this.cachedDataset || !this.datasetHash) {
      throw new ServiceUnavailableError(
        'Launches dataset is not loaded yet. Run npm run fetch:launches first.',
        'LAUNCHES_DATASET_UNAVAILABLE'
      );
    }

    const vehicleLower = query.vehicle?.toLowerCase();

    const filtered: IsroLaunch[] = this.cachedDataset.launches.filter(
      (launch) => {
        if (vehicleLower) {
          const matchesCode = launch.vehicleCode
            .toLowerCase()
            .includes(vehicleLower);
          const matchesType = (launch.launcherType ?? '')
            .toLowerCase()
            .includes(vehicleLower);
          if (!matchesCode && !matchesType) {
            return false;
          }
        }
        if (query.year !== undefined && launch.launchYear !== query.year) {
          return false;
        }
        if (query.outcome !== undefined && launch.outcome !== query.outcome) {
          return false;
        }
        return true;
      }
    );

    return {
      etag: precomputedEtag ?? this.computeEtag(query),
      response: {
        source: this.cachedDataset.source,
        fetchedAt: this.cachedDataset.fetchedAt,
        totalRecords: filtered.length,
        launches: filtered,
      },
    };
  }
}
