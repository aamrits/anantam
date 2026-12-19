import type {
  IsroMissionsDataset,
  MissionOverridesMap,
  SpacecraftMission,
} from './mission.types';
import { formatZodIssues } from './common';
import {
  isroMissionsDatasetSchema,
  missionOverridesMapSchema,
  spacecraftMissionSchema,
} from './mission.schema';

export interface ValidateDatasetOptions {
  previousDataset?: IsroMissionsDataset | null;
  minRetentionRatio?: number;
  allowCountDrop?: boolean;
}

export function findDuplicateMissionIds(
  missions: readonly SpacecraftMission[]
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const mission of missions) {
    if (seen.has(mission.id)) {
      duplicates.add(mission.id);
    } else {
      seen.add(mission.id);
    }
  }

  return Array.from(duplicates);
}

/**
 * Validates the ISRO missions dataset schema, uniqueness, and record-count retention.
 */
export function validateMissionsDataset(
  rawDataset: unknown,
  options: ValidateDatasetOptions = {}
): IsroMissionsDataset {
  const parsed = isroMissionsDatasetSchema.safeParse(rawDataset);
  if (!parsed.success) {
    throw new Error(
      `Mission dataset validation failed: ${formatZodIssues(parsed.error)}`
    );
  }

  const dataset = parsed.data;

  if (dataset.missions.length === 0) {
    throw new Error('Mission dataset validation failed: missions array is empty');
  }

  if (dataset.totalRecords !== dataset.missions.length) {
    throw new Error(
      `Mission dataset validation failed: totalRecords (${dataset.totalRecords}) does not match missions.length (${dataset.missions.length})`
    );
  }

  const duplicateIds = findDuplicateMissionIds(dataset.missions);
  if (duplicateIds.length > 0) {
    throw new Error(
      `Mission dataset validation failed: duplicate spacecraft IDs detected: ${duplicateIds.join(', ')}`
    );
  }

  const previous = options.previousDataset;
  if (
    previous &&
    previous.missions.length > 0 &&
    !options.allowCountDrop
  ) {
    const minRetentionRatio = options.minRetentionRatio ?? 0.9;
    const minAllowedCount = Math.floor(
      previous.missions.length * minRetentionRatio
    );
    if (dataset.missions.length < minAllowedCount) {
      throw new Error(
        `Mission dataset validation failed: unexpected record count drop from ${previous.missions.length} to ${dataset.missions.length} (minimum allowed: ${minAllowedCount})`
      );
    }
  }

  return dataset;
}

export function validateMissionOverrides(
  rawOverrides: unknown
): MissionOverridesMap {
  const parsed = missionOverridesMapSchema.safeParse(rawOverrides);
  if (!parsed.success) {
    throw new Error(
      `Mission overrides validation failed: ${formatZodIssues(parsed.error)}`
    );
  }
  return parsed.data;
}

export function validateSpacecraftMission(
  rawMission: unknown
): SpacecraftMission {
  return spacecraftMissionSchema.parse(rawMission);
}
