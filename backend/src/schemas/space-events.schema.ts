import { z } from 'zod';
import { createIsoDateSchema } from './common';

export const spaceEventTypeSchema = z.enum([
  'geomagnetic-storm',
  'meteor-shower',
  'eclipse',
]);

export const stormSeveritySchema = z.enum(['none', 'minor', 'major']);

export const geomagneticForecastDaySchema = z.object({
  dateLabel: z.string().min(1),
  maxKp: z.number().nonnegative().max(9),
});

export const geomagneticStormDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.literal('geomagnetic-storm'),
  source: z.literal('NOAA Space Weather Prediction Center'),
  sourceUrl: z.string().url(),
  feedUrl: z.string().url(),
  issuedAt: z.string().min(1),
  fetchedAt: z.string().datetime(),
  maxObservedKp: z.number().nonnegative().max(9).nullable(),
  maxExpectedKp: z.number().nonnegative().max(9),
  stormSeverity: stormSeveritySchema,
  rationale: z.string().min(1),
  forecastDays: z.array(geomagneticForecastDaySchema).min(1),
});

export const meteorShowerItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  peakNight: z.string().min(1),
  activeThrough: z.string().min(1),
  description: z.string().min(1),
});

export const meteorShowerDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.literal('meteor-shower'),
  source: z.literal('International Meteor Organization'),
  sourceUrl: z.string().url(),
  fetchedAt: z.string().datetime(),
  totalRecords: z.number().int().nonnegative(),
  events: z.array(meteorShowerItemSchema),
});

export const eclipseItemSchema = z.object({
  id: z.string().min(1),
  date: createIsoDateSchema(),
  dateRaw: z.string().min(1),
  eclipseType: z.string().min(1),
  visibility: z.string().min(1),
  description: z.string().min(1),
});

export const eclipseDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.literal('eclipse'),
  source: z.literal('NASA Science'),
  sourceUrl: z.string().url(),
  fetchedAt: z.string().datetime(),
  totalRecords: z.number().int().nonnegative(),
  events: z.array(eclipseItemSchema),
});

export const spaceEventsQuerySchema = z
  .object({
    type: spaceEventTypeSchema,
  })
  .strict();

export type SpaceEventType = z.infer<typeof spaceEventTypeSchema>;
export type StormSeverity = z.infer<typeof stormSeveritySchema>;
export type GeomagneticForecastDay = z.infer<
  typeof geomagneticForecastDaySchema
>;
export type GeomagneticStormDataset = z.infer<
  typeof geomagneticStormDatasetSchema
>;
export type MeteorShowerItem = z.infer<typeof meteorShowerItemSchema>;
export type MeteorShowerDataset = z.infer<typeof meteorShowerDatasetSchema>;
export type EclipseItem = z.infer<typeof eclipseItemSchema>;
export type EclipseDataset = z.infer<typeof eclipseDatasetSchema>;
export type SpaceEventsQueryParams = z.infer<typeof spaceEventsQuerySchema>;

export type GeomagneticStormApiResponse = GeomagneticStormDataset & {
  stale: boolean;
};
