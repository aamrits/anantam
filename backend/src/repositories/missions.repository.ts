import path from 'node:path';
import { mergeMissionOverrides } from '../scrapers/override-merger';
import type {
  IngestionReport,
  IsroMissionsDataset,
  MissionOverridesMap,
} from '../schemas/mission.types';
import { readJsonIfExists, writeJsonAtomic } from '../utils/fs';
import {
  validateMissionOverrides,
  validateMissionsDataset,
} from '../schemas/mission.validator';

export interface SaveDatasetOptions {
  allowCountDrop?: boolean;
  previousDataset?: IsroMissionsDataset | null;
  skipValidation?: boolean;
}

export class DatasetNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatasetNotFoundError';
    Object.setPrototypeOf(this, DatasetNotFoundError.prototype);
  }
}

export interface MissionsRepository {
  getDataset(): Promise<IsroMissionsDataset>;
  loadScrapedDataset(): Promise<IsroMissionsDataset | null>;
  saveScrapedDataset(
    dataset: IsroMissionsDataset,
    options?: SaveDatasetOptions
  ): Promise<void>;
  loadOverrides(): Promise<MissionOverridesMap>;
  saveIngestionReport(report: IngestionReport): Promise<void>;
}

export interface JsonMissionsRepositoryPaths {
  processedFilePath: string;
  overridesFilePath: string;
  reportFilePath: string;
}

/**
 * JSON-backed implementation of MissionsRepository.
 * Keeps automatically scraped data separate from manual overrides and merges at read time.
 */
export class JsonMissionsRepository implements MissionsRepository {
  public readonly paths: JsonMissionsRepositoryPaths;

  constructor(paths: {
    rawDir: string;
    processedDir: string;
    overridesDir: string;
  }) {
    this.paths = {
      processedFilePath: path.join(paths.processedDir, 'isro-missions.json'),
      overridesFilePath: path.join(paths.overridesDir, 'mission-overrides.json'),
      reportFilePath: path.join(paths.rawDir, 'isro-ingestion-report.json'),
    };
  }

  public async loadScrapedDataset(): Promise<IsroMissionsDataset | null> {
    const raw = await readJsonIfExists<unknown>(this.paths.processedFilePath);
    if (raw === null) {
      return null;
    }
    return validateMissionsDataset(raw, { allowCountDrop: true });
  }

  public async saveScrapedDataset(
    dataset: IsroMissionsDataset,
    options: SaveDatasetOptions = {}
  ): Promise<void> {
    if (options.skipValidation) {
      await writeJsonAtomic(this.paths.processedFilePath, dataset);
      return;
    }

    const previous =
      options.previousDataset !== undefined
        ? options.previousDataset
        : await this.loadScrapedDataset().catch(() => null);
    const validated = validateMissionsDataset(dataset, {
      previousDataset: previous,
      allowCountDrop: options.allowCountDrop,
    });
    await writeJsonAtomic(this.paths.processedFilePath, validated);
  }

  public async loadOverrides(): Promise<MissionOverridesMap> {
    const raw = await readJsonIfExists<unknown>(this.paths.overridesFilePath);
    if (raw === null) {
      return {};
    }
    return validateMissionOverrides(raw);
  }

  public async getDataset(): Promise<IsroMissionsDataset> {
    const scraped = await this.loadScrapedDataset();
    if (!scraped) {
      throw new DatasetNotFoundError(
        `Processed missions dataset not found at ${this.paths.processedFilePath}`
      );
    }

    const overrides = await this.loadOverrides();
    const mergedMissions = mergeMissionOverrides(scraped.missions, overrides);

    return validateMissionsDataset(
      {
        ...scraped,
        totalRecords: mergedMissions.length,
        missions: mergedMissions,
      },
      { allowCountDrop: true }
    );
  }

  public async saveIngestionReport(report: IngestionReport): Promise<void> {
    await writeJsonAtomic(this.paths.reportFilePath, report);
  }
}
