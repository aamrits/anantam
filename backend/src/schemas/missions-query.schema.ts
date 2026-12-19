import { z } from 'zod';
import { optionalTrimmedString, optionalYear } from './common';

export const missionsQuerySchema = z
  .object({
    search: optionalTrimmedString,
    category: optionalTrimmedString,
    launchYear: optionalYear,
    status: optionalTrimmedString,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type MissionsQueryParams = z.infer<typeof missionsQuerySchema>;
