import path from 'node:path';
import {
  debrisStatsDatasetSchema,
  type DebrisStatsDataset,
} from '../schemas/debris.schema';
import { ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

/**
 * Serves ESA space debris statistics from an in-memory cache loaded once at startup.
 */
export class DebrisService {
  private readonly filePath: string;
  private cachedStats: DebrisStatsDataset | null = null;
  private statsHash: string | null = null;

  constructor(processedDir: string) {
    this.filePath = path.join(processedDir, 'debris-stats.json');
  }

  public async initialize(): Promise<boolean> {
    const raw = await readJsonIfExists<unknown>(this.filePath);
    if (raw === null) {
      this.cachedStats = null;
      this.statsHash = null;
      return false;
    }

    const parsed = debrisStatsDatasetSchema.parse(raw);
    const hash = hashJson(parsed);

    this.cachedStats = parsed;
    this.statsHash = hash;
    return true;
  }

  public computeEtag(): string {
    if (!this.statsHash) {
      throw new ServiceUnavailableError(
        'Debris statistics dataset is not loaded yet. Run npm run fetch:debris-stats first.',
        'DEBRIS_DATASET_UNAVAILABLE'
      );
    }
    return formatEtag(this.statsHash);
  }

  public getStats(): { response: DebrisStatsDataset; etag: string } {
    if (!this.cachedStats || !this.statsHash) {
      throw new ServiceUnavailableError(
        'Debris statistics dataset is not loaded yet. Run npm run fetch:debris-stats first.',
        'DEBRIS_DATASET_UNAVAILABLE'
      );
    }

    return {
      etag: formatEtag(this.statsHash),
      response: this.cachedStats,
    };
  }
}
