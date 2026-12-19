import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { formatZodIssues } from '../schemas/common';
import { EXTERNAL_SOURCES } from './sources';

const BACKEND_ROOT = path.resolve(__dirname, '../..');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATA_DIR: z.string().min(1).default('data'),
  ISRO_BASE_URL: z.string().url().default(EXTERNAL_SOURCES.isro.baseUrl),
  ISRO_SPACECRAFT_LISTING_URL: z
    .string()
    .url()
    .default(EXTERNAL_SOURCES.isro.spacecraftMissionsUrl),
  SCRAPER_USER_AGENT: z
    .string()
    .min(1)
    .default('AnantamBot/1.0 (+https://github.com/anantam)'),
  SCRAPER_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  SCRAPER_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
  SCRAPER_RATE_LIMIT_MS: z.coerce.number().int().min(0).default(500),
  SCRAPER_MAX_RETRIES: z.coerce.number().int().min(0).max(10).default(3),
  NASA_API_KEY: z.string().optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  paths: {
    backendRoot: string;
    dataDir: string;
    rawDir: string;
    processedDir: string;
    overridesDir: string;
  };
  nasaApiKey?: string;
  scraper: {
    isroBaseUrl: string;
    isroSpacecraftListingUrl: string;
    userAgent: string;
    timeoutMs: number;
    concurrency: number;
    rateLimitMs: number;
    maxRetries: number;
  };
}

/**
 * Loads a .env file from the backend root if it exists and Node supports loadEnvFile.
 */
function loadDotEnvIfPresent(envFilePath: string): void {
  if (fs.existsSync(envFilePath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFilePath);
  }
}

/**
 * Parses and validates environment variables into a typed application config.
 */
export function loadConfig(sourceEnv?: NodeJS.ProcessEnv): AppConfig {
  if (!sourceEnv) {
    loadDotEnvIfPresent(path.join(BACKEND_ROOT, '.env'));
  }

  const parsed = envSchema.safeParse(sourceEnv ?? process.env);

  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${formatZodIssues(parsed.error, parsed.error.issues.length)}`
    );
  }

  const data = parsed.data;
  const trimmedNasaApiKey = data.NASA_API_KEY?.trim();
  const dataDir = path.isAbsolute(data.DATA_DIR)
    ? data.DATA_DIR
    : path.resolve(BACKEND_ROOT, data.DATA_DIR);

  return {
    nodeEnv: data.NODE_ENV,
    host: data.HOST,
    port: data.PORT,
    logLevel: data.LOG_LEVEL,
    paths: {
      backendRoot: BACKEND_ROOT,
      dataDir,
      rawDir: path.join(dataDir, 'raw'),
      processedDir: path.join(dataDir, 'processed'),
      overridesDir: path.join(dataDir, 'overrides'),
    },
    ...(trimmedNasaApiKey ? { nasaApiKey: trimmedNasaApiKey } : {}),
    scraper: {
      isroBaseUrl: data.ISRO_BASE_URL,
      isroSpacecraftListingUrl: data.ISRO_SPACECRAFT_LISTING_URL,
      userAgent: data.SCRAPER_USER_AGENT,
      timeoutMs: data.SCRAPER_TIMEOUT_MS,
      concurrency: data.SCRAPER_CONCURRENCY,
      rateLimitMs: data.SCRAPER_RATE_LIMIT_MS,
      maxRetries: data.SCRAPER_MAX_RETRIES,
    },
  };
}
