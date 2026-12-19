import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runIsroScrapeJob } from '../src/jobs/scrape-isro.job';
import { JsonMissionsRepository } from '../src/repositories/missions.repository';
import { HttpClient, HttpRequestError } from '../src/scrapers/http-client';
import { IsroScraper } from '../src/scrapers/isro.scraper';

function makeResponse(
  status: number,
  body: string,
  url = 'https://www.isro.gov.in/test.html'
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    url,
    text: async () => body,
  } as unknown as Response;
}

describe('Phase 5: HttpClient & IsroScraper Resilience', () => {
  it('retries transient 503/network errors with exponential backoff and succeeds', async () => {
    const sleepCalls: number[] = [];
    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(makeResponse(503, 'Busy'))
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce(makeResponse(200, '<html>ok</html>'));

    const client = new HttpClient({
      userAgent: 'AnantamTest/1.0',
      timeoutMs: 5000,
      maxRetries: 3,
      rateLimitMs: 0,
      baseBackoffMs: 100,
      fetchFn: fetchMock,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const res = await client.getText('https://www.isro.gov.in/test.html');

    expect(res.body).toBe('<html>ok</html>');
    expect(res.attempts).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleepCalls).toEqual([100, 200]);

    const firstInit = fetchMock.mock.calls[0]?.[1];
    expect((firstInit?.headers as Record<string, string>)['User-Agent']).toBe(
      'AnantamTest/1.0'
    );
  });

  it('does not retry permanent 404 responses', async () => {
    const sleepMock = jest.fn(async () => undefined);
    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(makeResponse(404, 'Not Found'));

    const client = new HttpClient({
      userAgent: 'AnantamTest/1.0',
      timeoutMs: 5000,
      maxRetries: 3,
      rateLimitMs: 0,
      baseBackoffMs: 100,
      fetchFn: fetchMock,
      sleepFn: sleepMock,
    });

    await expect(
      client.getText('https://www.isro.gov.in/missing.html')
    ).rejects.toMatchObject({
      name: 'HttpRequestError',
      statusCode: 404,
      attempts: 1,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).not.toHaveBeenCalled();
  });

  it('aborts and retries on request timeout', async () => {
    const sleepCalls: number[] = [];
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';

    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockRejectedValue(abortErr);

    const client = new HttpClient({
      userAgent: 'AnantamTest/1.0',
      timeoutMs: 250,
      maxRetries: 2,
      rateLimitMs: 0,
      baseBackoffMs: 50,
      fetchFn: fetchMock,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    await expect(
      client.getText('https://www.isro.gov.in/slow.html')
    ).rejects.toThrow('Request timed out after 250ms');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleepCalls).toEqual([50, 100]);
  });

  it('deduplicates shared detail URLs and isolates individual detail-page failures', async () => {
    const listingHtml = `
      <html><body><table>
        <tr><th>Sl No</th><th>Satellite</th><th>Launch Date</th><th>Launch Vehicle</th><th>Status</th></tr>
        <tr><td colspan="5">Technology Demonstration Missions</td></tr>
        <tr><td>1</td><td><a href="mission_SpaDeX.html">SPADEX-A</a></td><td>30-12-2024</td><td>PSLV C60</td><td>Operational</td></tr>
        <tr><td>2</td><td><a href="mission_SpaDeX.html">SPADEX-B</a></td><td>30-12-2024</td><td>PSLV C60</td><td>Operational</td></tr>
        <tr><td>3</td><td><a href="Broken_Page.html">BrokenSat</a></td><td>01-01-2024</td><td>PSLV</td><td>Operational</td></tr>
        <tr><td>4</td><td>NISAR</td><td>30-07-2025</td><td><a href="Mission_GSLVF16.html">GSLV-F16</a></td><td>Operational</td></tr>
      </table></body></html>
    `;

    const spadexHtml = `<html><head><title>SpaDeX</title></head><body><main><p>Docking tech demo.</p></main></body></html>`;

    const fetchMock = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('SpacecraftMissions.html')) {
          return makeResponse(200, listingHtml, url);
        }
        if (url.endsWith('mission_SpaDeX.html')) {
          return makeResponse(200, spadexHtml, url);
        }
        if (url.endsWith('Broken_Page.html')) {
          return makeResponse(404, 'Not found', url);
        }
        throw new Error(`Unexpected URL fetched: ${url}`);
      });

    const httpClient = new HttpClient({
      userAgent: 'AnantamTest/1.0',
      timeoutMs: 5000,
      maxRetries: 0,
      rateLimitMs: 0,
      fetchFn: fetchMock,
    });

    const scraper = new IsroScraper({
      listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
      concurrency: 2,
      httpClient,
    });

    const result = await scraper.scrapeAll();

    // 1 listing + 2 unique detail pages (SpaDeX fetched ONCE, Broken_Page once; NISAR launch vehicle link NOT fetched)
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.uniqueDetailUrlsCount).toBe(2);
    expect(result.listingRows).toHaveLength(4);
    expect(result.detailPagesByUrl.size).toBe(1);
    expect(result.failedUrls).toEqual([
      expect.objectContaining({
        url: 'https://www.isro.gov.in/Broken_Page.html',
        stage: 'detail',
        statusCode: 404,
        attempts: 1,
      }),
    ]);
  });

  it('aborts dataset replacement when detail failure ratio exceeds threshold', async () => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'anantam-p5-'));
    try {
      const repository = new JsonMissionsRepository({
        rawDir: path.join(rootDir, 'raw'),
        processedDir: path.join(rootDir, 'processed'),
        overridesDir: path.join(rootDir, 'overrides'),
      });

      await expect(
        runIsroScrapeJob({
          listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
          repository,
          maxDetailFailureRatio: 0.2,
          scraper: {
            async scrapeAll() {
              return {
                listingUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
                listingRows: [
                  {
                    serialNumber: '1',
                    name: 'Sat-1',
                    category: 'Earth Observation',
                    detailUrl: 'https://www.isro.gov.in/Sat_1.html',
                    launchDateRaw: '01-01-2024',
                    launchVehicle: 'PSLV',
                    statusRaw: 'Operational',
                  },
                ],
                detailPagesByUrl: new Map(),
                uniqueDetailUrlsCount: 1,
                failedUrls: [
                  {
                    url: 'https://www.isro.gov.in/Sat_1.html',
                    stage: 'detail',
                    statusCode: 500,
                    error: new HttpRequestError(
                      'HTTP 500',
                      'https://www.isro.gov.in/Sat_1.html',
                      4,
                      500
                    ).message,
                    attempts: 4,
                  },
                ],
              };
            },
          },
        })
      ).rejects.toThrow('Detail-page failure ratio too high');

      expect(await repository.loadScrapedDataset()).toBeNull();
    } finally {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });
});
