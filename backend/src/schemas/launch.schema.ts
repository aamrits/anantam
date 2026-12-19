import { z } from 'zod';
import {
  createIsoDateSchema,
  createSlugSchema,
  optionalTrimmedString,
  optionalYear,
} from './common';

export const launchOutcomeSchema = z.enum(['success', 'failure']);
export const launchOutcomeSourceSchema = z.enum([
  'isro-remark',
  'override',
  'no-remark',
]);

export const isroLaunchSchema = z.object({
  id: createSlugSchema('Launch ID must be a lowercase slug'),
  name: z.string().min(1),
  vehicleCode: z.string().min(1),
  launcherType: z.string().min(1).nullable(),
  launchDate: createIsoDateSchema('launchDate must be ISO YYYY-MM-DD'),
  launchDateRaw: z.string().min(1),
  launchYear: z.number().int().min(1950).max(2100),
  payloads: z.array(z.string().min(1)),
  outcome: launchOutcomeSchema,
  outcomeSource: launchOutcomeSourceSchema,
  remarks: z.string().min(1).nullable(),
  note: z.string().min(1).nullable().optional(),
  sourceUrl: z.string().url(),
});

export const isroLaunchesDatasetSchema = z.object({
  source: z.literal('isro-launch-missions'),
  fetchedAt: z.string().datetime(),
  totalRecords: z.number().int().nonnegative(),
  launches: z.array(isroLaunchSchema),
});

export const launchOverrideEntrySchema = z.object({
  outcome: launchOutcomeSchema.optional(),
  note: z.string().min(1).nullable().optional(),
  sourceUrl: z.string().url().optional(),
});

export const launchOverridesMapSchema = z.record(
  z.string().min(1),
  launchOverrideEntrySchema
);

const optionalOutcome = z.preprocess((val) => {
  if (typeof val === 'string') {
    const trimmed = val.trim().toLowerCase();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return val;
}, launchOutcomeSchema.optional());

export const launchesQuerySchema = z
  .object({
    vehicle: optionalTrimmedString,
    year: optionalYear,
    outcome: optionalOutcome,
  })
  .strict();

export type LaunchOutcome = z.infer<typeof launchOutcomeSchema>;
export type LaunchOutcomeSource = z.infer<typeof launchOutcomeSourceSchema>;
export type IsroLaunch = z.infer<typeof isroLaunchSchema>;
export type IsroLaunchesDataset = z.infer<typeof isroLaunchesDatasetSchema>;
export type LaunchOverrideEntry = z.infer<typeof launchOverrideEntrySchema>;
export type LaunchOverridesMap = z.infer<typeof launchOverridesMapSchema>;
export type LaunchesQueryParams = z.infer<typeof launchesQuerySchema>;
