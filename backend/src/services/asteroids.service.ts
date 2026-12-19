import path from 'node:path';
import {
  asteroidsReportSchema,
  type AsteroidsApiResponse,
  type AsteroidsReport,
} from '../schemas/asteroid.schema';
import { getUtcDateString } from '../utils/date';
import { ServiceUnavailableError } from '../utils/errors';
import { readJsonIfExists } from '../utils/fs';
import { formatEtag, hashJson } from '../utils/http';

export class AsteroidsService {
  private readonly filePath: string;
  private readonly now: () => Date;
  private cachedReport: AsteroidsReport | null = null;
  private reportHash: string | null = null;

  constructor(processedDir: string, now: () => Date = () => new Date()) {
    this.filePath = path.join(processedDir, 'asteroids-report.json');
    this.now = now;
  }

  /**
   * Loads asteroids-report.json into memory once at startup.
   * Returns false if the file does not exist yet.
   */
  public async initialize(): Promise<boolean> {
    const raw = await readJsonIfExists<unknown>(this.filePath);
    if (raw === null) {
      this.cachedReport = null;
      this.reportHash = null;
      return false;
    }

    const parsed = asteroidsReportSchema.parse(raw);
    const hash = hashJson(parsed);

    this.cachedReport = parsed;
    this.reportHash = hash;
    return true;
  }

  private isStale(reportDate: string, todayUtc: string): boolean {
    return reportDate < todayUtc;
  }

  public computeEtag(): string {
    if (!this.cachedReport || !this.reportHash) {
      throw new ServiceUnavailableError(
        'Asteroids dataset is not loaded yet. Run npm run fetch:asteroids first.',
        'ASTEROIDS_DATASET_UNAVAILABLE'
      );
    }

    const todayUtc = getUtcDateString(this.now());
    const stale = this.isStale(this.cachedReport.date, todayUtc);
    return formatEtag(hashJson(`${this.reportHash}:${stale}`));
  }

  public getReport(precomputedEtag?: string): {
    response: AsteroidsApiResponse;
    etag: string;
  } {
    if (!this.cachedReport || !this.reportHash) {
      throw new ServiceUnavailableError(
        'Asteroids dataset is not loaded yet. Run npm run fetch:asteroids first.',
        'ASTEROIDS_DATASET_UNAVAILABLE'
      );
    }

    const todayUtc = getUtcDateString(this.now());
    const stale = this.isStale(this.cachedReport.date, todayUtc);

    return {
      etag:
        precomputedEtag ?? formatEtag(hashJson(`${this.reportHash}:${stale}`)),
      response: {
        ...this.cachedReport,
        stale,
      },
    };
  }
}
