import { z } from 'zod';
import { createIsoDateSchema } from './common';

export const debrisEstimatedSchema = z.object({
  over10cm: z.number().int().nonnegative(),
  from1to10cm: z.number().int().nonnegative(),
  from1mmTo1cm: z.number().int().nonnegative(),
  referenceEpoch: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'referenceEpoch must be YYYY-MM'),
});

export const debrisStatsDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  asOf: createIsoDateSchema('asOf must be YYYY-MM-DD'),
  source: z.literal('ESA Space Debris Office, Space Environment Statistics'),
  sourceUrl: z.string().url(),
  reportUrl: z.string().url(),
  fetchedAt: z.string().datetime(),
  tracked: z.number().int().nonnegative(),
  stillInSpace: z.number().int().nonnegative(),
  functioning: z.number().int().nonnegative(),
  totalMassTonnes: z.number().int().nonnegative(),
  estimated: debrisEstimatedSchema,
});

export type DebrisEstimated = z.infer<typeof debrisEstimatedSchema>;
export type DebrisStatsDataset = z.infer<typeof debrisStatsDatasetSchema>;
