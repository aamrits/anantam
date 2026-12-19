import { z, type ZodError } from 'zod';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function createSlugSchema(message?: string) {
  return message
    ? z.string().min(1).regex(SLUG_PATTERN, message)
    : z.string().min(1).regex(SLUG_PATTERN);
}

export function createIsoDateSchema(message?: string) {
  return message
    ? z.string().regex(ISO_DATE_PATTERN, message)
    : z.string().regex(ISO_DATE_PATTERN);
}

export const optionalTrimmedString = z
  .string()
  .optional()
  .transform((val) => {
    if (val === undefined) {
      return undefined;
    }
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

export const optionalYear = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') {
    return undefined;
  }
  return val;
}, z.coerce.number().int().min(1950).max(2100).optional());

export function formatZodIssues(error: ZodError, maxIssues = 10): string {
  return error.issues
    .slice(0, maxIssues)
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
}
