import { z } from 'zod';
import { createIsoDateSchema } from './common';

export const nasaCloseApproachSchema = z.object({
  close_approach_date: z.string().optional(),
  miss_distance: z.object({
    lunar: z.union([z.string(), z.number()]).refine(
      (val) => {
        const num = Number(val);
        return Number.isFinite(num) && num >= 0;
      },
      { message: 'miss_distance.lunar must be a finite non-negative number' }
    ),
  }),
});

export const nasaNeoObjectSchema = z.object({
  name: z.string().min(1),
  estimated_diameter: z.object({
    meters: z.object({
      estimated_diameter_min: z.number().nonnegative(),
      estimated_diameter_max: z.number().nonnegative(),
    }),
  }),
  is_potentially_hazardous_asteroid: z.boolean(),
  close_approach_data: z.array(nasaCloseApproachSchema).min(1),
});

export const nasaNeoWsFeedSchema = z.object({
  element_count: z.number().int().nonnegative(),
  near_earth_objects: z.record(z.string(), z.array(nasaNeoObjectSchema)),
});

export const asteroidVsMoonSchema = z.enum(['closer', 'farther']);

export const asteroidItemSchema = z.object({
  name: z.string().min(1),
  diameterM: z.number().nonnegative(),
  distanceLunar: z.number().nonnegative(),
  hazardous: z.boolean(),
  vsMoon: asteroidVsMoonSchema,
});

export const asteroidsSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  hazardousCount: z.number().int().nonnegative(),
  closerThanMoonCount: z.number().int().nonnegative(),
  closest: z
    .object({
      name: z.string().min(1),
      distanceLunar: z.number().nonnegative(),
    })
    .nullable(),
});

export const asteroidsReportSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.literal('NASA NeoWs'),
  sourceUrl: z.string().url(),
  date: createIsoDateSchema('date must be YYYY-MM-DD'),
  fetchedAt: z.string().datetime(),
  summary: asteroidsSummarySchema,
  asteroids: z.array(asteroidItemSchema),
});

export type NasaNeoWsFeed = z.infer<typeof nasaNeoWsFeedSchema>;
export type NasaNeoObject = z.infer<typeof nasaNeoObjectSchema>;
export type AsteroidVsMoon = z.infer<typeof asteroidVsMoonSchema>;
export type AsteroidItem = z.infer<typeof asteroidItemSchema>;
export type AsteroidsSummary = z.infer<typeof asteroidsSummarySchema>;
export type AsteroidsReport = z.infer<typeof asteroidsReportSchema>;

export interface AsteroidsApiResponse extends AsteroidsReport {
  stale: boolean;
}
