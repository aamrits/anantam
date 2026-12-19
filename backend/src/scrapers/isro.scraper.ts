import { parseSpacecraftDetail } from './isro-detail.parser';
import { parseSpacecraftListing } from './isro-listing.parser';
import type {
  FailedScrapeUrl,
  ListingSpacecraftRow,
  ParsedDetailPage,
} from '../schemas/mission.types';
import { mapWithConcurrency } from '../utils/async';
import { HttpClient, HttpRequestError } from './http-client';

export interface ScrapeIsroMissionsResult {
  listingUrl: string;
  listingRows: ListingSpacecraftRow[];
  detailPagesByUrl: Map<string, ParsedDetailPage>;
  uniqueDetailUrlsCount: number;
  failedUrls: FailedScrapeUrl[];
}

export interface IsroScraperOptions {
  listingUrl: string;
  concurrency: number;
  httpClient: HttpClient;
}

/**
 * Coordinates scraping the ISRO Spacecraft Missions listing and deduplicated detail pages.
 */
export class IsroScraper {
  private readonly listingUrl: string;
  private readonly concurrency: number;
  private readonly httpClient: HttpClient;

  constructor(options: IsroScraperOptions) {
    this.listingUrl = options.listingUrl;
    this.concurrency = options.concurrency;
    this.httpClient = options.httpClient;
  }

  public async scrapeAll(): Promise<ScrapeIsroMissionsResult> {
    const failedUrls: FailedScrapeUrl[] = [];

    const listingResponse = await this.httpClient.getText(this.listingUrl);
    const listingRows = parseSpacecraftListing(
      listingResponse.body,
      this.listingUrl
    );

    const uniqueDetailUrls = Array.from(
      new Set(
        listingRows
          .map((row) => row.detailUrl)
          .filter((url): url is string => url !== null)
      )
    );

    const detailPagesByUrl = new Map<string, ParsedDetailPage>();

    await mapWithConcurrency(
      uniqueDetailUrls,
      this.concurrency,
      async (detailUrl) => {
        try {
          const response = await this.httpClient.getText(detailUrl);
          const parsed = parseSpacecraftDetail(response.body, detailUrl);
          detailPagesByUrl.set(detailUrl, parsed);
        } catch (error) {
          if (error instanceof HttpRequestError) {
            failedUrls.push({
              url: detailUrl,
              stage: 'detail',
              statusCode: error.statusCode,
              error: error.message,
              attempts: error.attempts,
            });
          } else {
            failedUrls.push({
              url: detailUrl,
              stage: 'detail',
              error: error instanceof Error ? error.message : String(error),
              attempts: 1,
            });
          }
        }
      }
    );

    return {
      listingUrl: this.listingUrl,
      listingRows,
      detailPagesByUrl,
      uniqueDetailUrlsCount: uniqueDetailUrls.length,
      failedUrls,
    };
  }
}
