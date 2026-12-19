import { z } from 'zod';
import { createIsoDateSchema, createSlugSchema } from './common';

export const missionImageSchema = z.object({
  url: z.string().url(),
  alt: z.string().nullable(),
  attribution: z.string().nullable(),
});

export const missionOrbitSchema = z.object({
  summary: z.string().nullable(),
  type: z.string().nullable(),
  inclination: z.string().nullable(),
});

export const spacecraftMissionSchema = z.object({
  id: createSlugSchema('Mission ID must be a lowercase slug'),
  name: z.string().min(1),
  category: z.string().min(1).nullable(),
  description: z.string().min(1).nullable(),
  launchDate: createIsoDateSchema('launchDate must be ISO YYYY-MM-DD').nullable(),
  launchDateRaw: z.string().min(1).nullable(),
  launchYear: z.number().int().min(1950).max(2100).nullable(),
  launchVehicle: z.string().min(1).nullable(),
  launchLocation: z.string().min(1).nullable(),
  missionLife: z.string().min(1).nullable(),
  missionStatus: z.string().min(1).nullable(),
  launchMass: z.string().min(1).nullable(),
  launchMassKg: z.number().nonnegative().nullable(),
  powerWatts: z.number().nonnegative().nullable(),
  payloads: z.array(z.string().min(1)),
  orbit: missionOrbitSchema,
  images: z.array(missionImageSchema),
  specifications: z.record(z.string().min(1), z.string().min(1)),
  sourceUrl: z.string().url(),
  listingUrl: z.string().url(),
  additionalDescription: z.string().min(1).nullable().optional(),
});

export const isroMissionsDatasetSchema = z.object({
  source: z.literal('isro-spacecraft-missions'),
  fetchedAt: z.string().datetime(),
  totalRecords: z.number().int().nonnegative(),
  missions: z.array(spacecraftMissionSchema),
});

export const missionOverrideEntrySchema = spacecraftMissionSchema
  .omit({ id: true })
  .extend({
    orbit: missionOrbitSchema.partial(),
  })
  .partial();

export const missionOverridesMapSchema = z.record(
  z.string().min(1),
  missionOverrideEntrySchema
);
