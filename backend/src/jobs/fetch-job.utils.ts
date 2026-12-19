import { isDeepStrictEqual } from 'node:util';
import type { ZodType } from 'zod';
import { readJsonIfExists, writeJsonAtomic } from '../utils/fs';

export function withoutFetchedAt<T extends { fetchedAt: string }>(
  obj: T
): Omit<T, 'fetchedAt'> {
  const { fetchedAt: _ignored, ...rest } = obj;
  return rest;
}

export interface RunFetchAndSaveJobOptions<T extends { fetchedAt: string }> {
  sourceUrl: string;
  outputFilePath: string;
  fetchText: (url: string) => Promise<string>;
  parse: (raw: string, fetchedAtIso: string) => T;
  previousSchema?: ZodType<T>;
  now?: () => Date;
}

export async function runFetchAndSaveJob<T extends { fetchedAt: string }>(
  options: RunFetchAndSaveJobOptions<T>
): Promise<{ dataset: T; changed: boolean }> {
  const nowDate = (options.now ?? (() => new Date()))();
  const fetchedAtIso = nowDate.toISOString();

  const raw = await options.fetchText(options.sourceUrl);
  const dataset = options.parse(raw, fetchedAtIso);

  const previousRaw = await readJsonIfExists<unknown>(
    options.outputFilePath
  ).catch(() => null);

  let previous: T | null = null;
  if (previousRaw && typeof previousRaw === 'object') {
    if (options.previousSchema) {
      const parsedPrevious = options.previousSchema.safeParse(previousRaw);
      previous = parsedPrevious.success ? parsedPrevious.data : null;
    } else if ('fetchedAt' in previousRaw) {
      previous = previousRaw as T;
    }
  }

  if (
    previous &&
    isDeepStrictEqual(withoutFetchedAt(previous), withoutFetchedAt(dataset))
  ) {
    return { dataset, changed: false };
  }

  await writeJsonAtomic(options.outputFilePath, dataset);
  return { dataset, changed: true };
}
