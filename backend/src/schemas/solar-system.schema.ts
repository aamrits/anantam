import { z } from 'zod';
import {
  createIsoDateSchema,
  createSlugSchema,
  optionalTrimmedString,
} from './common';

export const solarSystemBodyTypeSchema = z.enum([
  'planet',
  'dwarf-planet',
  'moon',
]);

export const solarSystemBodySchema = z.object({
  id: createSlugSchema(),
  name: z.string().min(1),
  type: solarSystemBodyTypeSchema,
  parentBodyId: z.string().min(1).nullable(),
  orderFromSun: z.number().int().positive().nullable(),
  diameterKm: z.number().positive(),
  distanceFromSunAu: z.number().nonnegative(),
  orbitalPeriod: z.string().min(1),
  dayLengthEarthDays: z.number().positive(),
  gravityMs2: z.number().nonnegative(),
  averageTempC: z.number(),
  atmosphere: z.string().min(1),
  moonsCount: z.number().int().nonnegative(),
  moonsCountAsOf: createIsoDateSchema(),
  sizeRelativeToEarth: z.number().positive(),
  summary: z.string().min(1),
  source: z.string().min(1),
  sourceUrl: z.string().url(),
  lastReviewed: createIsoDateSchema(),
});

export const solarSystemBodiesDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.string().min(1),
  sourceUrl: z.string().url(),
  lastReviewed: createIsoDateSchema(),
  totalRecords: z.number().int().nonnegative(),
  bodies: z.array(solarSystemBodySchema),
});

export const solarSystemFactSchema = z.object({
  id: z.string().min(1),
  bodyId: z.string().min(1).nullable(),
  category: z.string().min(1),
  text: z.string().min(1),
  source: z.string().min(1),
  sourceUrl: z.string().url(),
  lastReviewed: createIsoDateSchema(),
});

export const solarSystemFactsDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.string().min(1),
  sourceUrl: z.string().url(),
  lastReviewed: createIsoDateSchema(),
  totalRecords: z.number().int().nonnegative(),
  facts: z.array(solarSystemFactSchema),
});

export const solarSystemOverridesSchema = z.object({
  bodies: z
    .record(z.string().min(1), solarSystemBodySchema.omit({ id: true }).partial())
    .optional(),
});

export const solarSystemBodiesQuerySchema = z
  .object({
    type: solarSystemBodyTypeSchema.optional(),
    parentBodyId: optionalTrimmedString,
  })
  .strict();

export const solarSystemFactsQuerySchema = z
  .object({
    bodyId: optionalTrimmedString,
    category: optionalTrimmedString,
  })
  .strict();

export type SolarSystemBodyType = z.infer<typeof solarSystemBodyTypeSchema>;
export type SolarSystemBody = z.infer<typeof solarSystemBodySchema>;
export type SolarSystemBodiesDataset = z.infer<
  typeof solarSystemBodiesDatasetSchema
>;
export type SolarSystemFact = z.infer<typeof solarSystemFactSchema>;
export type SolarSystemFactsDataset = z.infer<
  typeof solarSystemFactsDatasetSchema
>;
export type SolarSystemOverrides = z.infer<typeof solarSystemOverridesSchema>;
export type SolarSystemBodiesQueryParams = z.infer<
  typeof solarSystemBodiesQuerySchema
>;
export type SolarSystemFactsQueryParams = z.infer<
  typeof solarSystemFactsQuerySchema
>;
