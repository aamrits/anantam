import type { AppConfig } from '../config';
import { HttpClient, type HttpClientOptions } from '../scrapers/http-client';

export function createJobHttpClient(
  config: AppConfig,
  overrides: Partial<HttpClientOptions> = {}
): HttpClient {
  return new HttpClient({
    userAgent: config.scraper.userAgent,
    timeoutMs: config.scraper.timeoutMs,
    maxRetries: config.scraper.maxRetries,
    rateLimitMs: config.scraper.rateLimitMs,
    ...overrides,
  });
}

export function runCliJob(
  jobName: string,
  fn: () => Promise<void>,
  formatError: (message: string) => string = (msg) => msg
): void {
  fn().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[anantam] ${jobName} failed: ${formatError(message)}`);
    process.exit(1);
  });
}
