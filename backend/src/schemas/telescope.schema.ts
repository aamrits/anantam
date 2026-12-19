import { z } from 'zod';
import {
  createIsoDateSchema,
  createSlugSchema,
  optionalTrimmedString,
} from './common';

export const telescopeStatusSchema = z.enum([
  'operating',
  'retired',
  'planned',
]);

export const telescopeSourceSchema = z.object({
  label: z.string().min(1),
  url: z.string().url(),
});

export const telescopeImageSchema = z.object({
  nasaId: z.string().min(1),
  url: z.string().url(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  altText: z.string().min(1),
  credit: z.string().min(1),
  dateCreated: z.string().min(1),
});

export const telescopeBaseSchema = z.object({
  id: createSlugSchema('Telescope ID must be a lowercase slug'),
  name: z.string().min(1),
  status: telescopeStatusSchema,
  agency: z.array(z.string().min(1)).min(1),
  wavelength: z.array(z.string().min(1)).min(1),
  launchDate: createIsoDateSchema().nullable(),
  endDate: createIsoDateSchema().nullable(),
  summary: z.string().min(1),
  majorDiscoveries: z.array(z.string().min(1)),
  sources: z.array(telescopeSourceSchema).min(1),
  imageSearchQuery: z.string().min(1),
  lastReviewed: createIsoDateSchema(),
});

export const telescopesDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.string().min(1),
  lastReviewed: createIsoDateSchema(),
  totalRecords: z.number().int().nonnegative(),
  telescopes: z.array(telescopeBaseSchema),
});

export const telescopeImagesDatasetSchema = z.object({
  schemaVersion: z.literal(1),
  source: z.literal('NASA Image and Video Library'),
  sourceUrl: z.string().url(),
  fetchedAt: z.string().datetime(),
  maxImagesPerTelescope: z.number().int().positive().max(29),
  imagesByTelescope: z.record(z.string().min(1), z.array(telescopeImageSchema)),
});

export const telescopeOverrideEntrySchema = telescopeBaseSchema
  .omit({ id: true })
  .partial()
  .extend({
    excludedNasaIds: z.array(z.string().min(1)).optional(),
  });

export const telescopeOverridesSchema = z.object({
  telescopes: z
    .record(z.string().min(1), telescopeOverrideEntrySchema)
    .optional(),
});

export const telescopesQuerySchema = z
  .object({
    status: telescopeStatusSchema.optional(),
    agency: optionalTrimmedString,
    wavelength: optionalTrimmedString,
  })
  .strict();

// NASA Image and Video Library API (v1.1 /search) schemas
export const nasaImageLinkSchema = z.object({
  href: z.string().url(),
  rel: z.string().optional(),
  render: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  size: z.number().nonnegative().optional(),
});

export const nasaImageDataSchema = z.object({
  nasa_id: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  description_508: z.string().optional(),
  secondary_creator: z.string().optional(),
  photographer: z.string().optional(),
  center: z.string().optional(),
  date_created: z.string().optional(),
  media_type: z.string().optional(),
  keywords: z.array(z.string()).optional(),
});

export const nasaImagesSearchResponseSchema = z.object({
  collection: z.object({
    version: z.string().optional(),
    items: z.array(
      z.object({
        href: z.string().optional(),
        data: z.array(nasaImageDataSchema).optional(),
        links: z.array(nasaImageLinkSchema).optional(),
      })
    ),
    metadata: z
      .object({
        total_hits: z.number().int().nonnegative(),
      })
      .optional(),
  }),
});

export type TelescopeStatus = z.infer<typeof telescopeStatusSchema>;
export type TelescopeSource = z.infer<typeof telescopeSourceSchema>;
export type TelescopeImage = z.infer<typeof telescopeImageSchema>;
export type TelescopeBase = z.infer<typeof telescopeBaseSchema>;
export type TelescopesDataset = z.infer<typeof telescopesDatasetSchema>;
export type TelescopeImagesDataset = z.infer<
  typeof telescopeImagesDatasetSchema
>;
export type TelescopeOverrides = z.infer<typeof telescopeOverridesSchema>;
export type TelescopesQueryParams = z.infer<typeof telescopesQuerySchema>;

export interface TelescopeListItem {
  id: string;
  name: string;
  status: TelescopeStatus;
  agency: string[];
  wavelength: string[];
  launchDate: string | null;
  endDate: string | null;
  operatingYears: number | null;
  summary: string;
  majorDiscoveries: string[];
  sources: TelescopeSource[];
  imageCount: number;
  featuredImage: TelescopeImage | null;
  lastReviewed: string;
}

export interface TelescopeDetailItem extends Omit<TelescopeListItem, 'featuredImage'> {
  images: TelescopeImage[];
  imagesFetchedAt: string | null;
}

export interface TelescopesListResponse {
  schemaVersion: 1;
  source: string;
  imagesFetchedAt: string | null;
  lastReviewed: string;
  totalRecords: number;
  telescopes: TelescopeListItem[];
}
