import type {
  MissionOverrideEntry,
  MissionOverridesMap,
  SpacecraftMission,
} from '../schemas/mission.types';
import { spacecraftMissionSchema } from '../schemas/mission.schema';

function applyOverride(
  mission: SpacecraftMission,
  override: MissionOverrideEntry
): SpacecraftMission {
  const { orbit, specifications, ...scalarOverrides } = override;

  const merged: SpacecraftMission = {
    ...mission,
    ...scalarOverrides,
    id: mission.id,
    orbit: {
      ...mission.orbit,
      ...(orbit ?? {}),
    },
    specifications: {
      ...mission.specifications,
      ...(specifications ?? {}),
    },
  };

  return spacecraftMissionSchema.parse(merged);
}

/**
 * Applies manual overrides by spacecraft ID without mutating the scraped missions array.
 */
export function mergeMissionOverrides(
  missions: readonly SpacecraftMission[],
  overrides: MissionOverridesMap
): SpacecraftMission[] {
  return missions.map((mission) => {
    const override = overrides[mission.id];
    if (!override) {
      return {
        ...mission,
        orbit: { ...mission.orbit },
        payloads: [...mission.payloads],
        images: mission.images.map((img) => ({ ...img })),
        specifications: { ...mission.specifications },
      };
    }
    return applyOverride(mission, override);
  });
}
