import { sleep } from '../utils/async';

export interface HttpFetchResult {
  url: string;
  statusCode: number;
  body: string;
  attempts: number;
}

export class HttpRequestError extends Error {
  public readonly url: string;
  public readonly statusCode?: number;
  public readonly attempts: number;

  constructor(
    message: string,
    url: string,
    attempts: number,
    statusCode?: number
  ) {
    super(message);
    this.name = 'HttpRequestError';
    this.url = url;
    this.attempts = attempts;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, HttpRequestError.prototype);
  }
}

export interface HttpClientOptions {
  userAgent: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitMs: number;
  baseBackoffMs?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

/**
 * Respectful HTTP client with timeouts, rate limiting, and exponential backoff retries.
 */
export class HttpClient {
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly rateLimitMs: number;
  private readonly baseBackoffMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private rateLimitChain: Promise<void> = Promise.resolve();
  private lastRequestStartedAt = 0;

  constructor(options: HttpClientOptions) {
    this.userAgent = options.userAgent;
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = options.maxRetries;
    this.rateLimitMs = options.rateLimitMs;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? sleep;
  }

  /**
   * Serializes request start times so outgoing requests respect rateLimitMs even under concurrency.
   */
  private async waitForRateLimitSlot(): Promise<void> {
    if (this.rateLimitMs <= 0) {
      return;
    }

    const previous = this.rateLimitChain;
    let release!: () => void;
    this.rateLimitChain = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      const now = Date.now();
      const elapsed = now - this.lastRequestStartedAt;
      if (this.lastRequestStartedAt > 0 && elapsed < this.rateLimitMs) {
        await this.sleepFn(this.rateLimitMs - elapsed);
      }
      this.lastRequestStartedAt = Date.now();
    } finally {
      release();
    }
  }

  /**
   * Fetches an HTML/text document with timeout and exponential backoff on transient failures.
   */
  public async getText(url: string): Promise<HttpFetchResult> {
    const maxAttempts = this.maxRetries + 1;
    let lastError: Error | null = null;
    let lastStatusCode: number | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await this.waitForRateLimitSlot();

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => {
        controller.abort();
      }, this.timeoutMs);

      try {
        const response = await this.fetchFn(url, {
          method: 'GET',
          headers: {
            'User-Agent': this.userAgent,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: controller.signal,
        });

        clearTimeout(timeoutHandle);
        lastStatusCode = response.status;

        if (!response.ok) {
          const isRetryable = RETRYABLE_STATUS_CODES.has(response.status);
          const error = new HttpRequestError(
            `HTTP ${response.status} ${response.statusText || 'Error'} for ${url}`,
            url,
            attempt,
            response.status
          );

          if (!isRetryable || attempt === maxAttempts) {
            throw error;
          }

          lastError = error;
          await this.sleepFn(this.computeBackoffMs(attempt));
          continue;
        }

        const body = await response.text();
        return {
          url: response.url || url,
          statusCode: response.status,
          body,
          attempts: attempt,
        };
      } catch (error) {
        clearTimeout(timeoutHandle);

        if (error instanceof HttpRequestError && !RETRYABLE_STATUS_CODES.has(error.statusCode ?? 0)) {
          throw error;
        }

        const normalizedError =
          error instanceof Error
            ? error.name === 'AbortError'
              ? new Error(`Request timed out after ${this.timeoutMs}ms for ${url}`)
              : error
            : new Error(String(error));

        lastError = normalizedError;

        if (attempt === maxAttempts) {
          throw new HttpRequestError(
            normalizedError.message,
            url,
            attempt,
            lastStatusCode
          );
        }

        await this.sleepFn(this.computeBackoffMs(attempt));
      }
    }

    throw new HttpRequestError(
      lastError?.message ?? `Failed to fetch ${url}`,
      url,
      maxAttempts,
      lastStatusCode
    );
  }

  private computeBackoffMs(attempt: number): number {
    return this.baseBackoffMs * Math.pow(2, attempt - 1);
  }
}
