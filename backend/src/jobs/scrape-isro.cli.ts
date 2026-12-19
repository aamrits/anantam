import { loadConfig } from '../config';
import { JsonMissionsRepository } from '../repositories/missions.repository';
import { IsroScraper } from '../scrapers/isro.scraper';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runIsroScrapeJob } from './scrape-isro.job';

async function main(): Promise<void> {
  const allowCountDrop = process.argv.includes('--force');
  const config = loadConfig();

  const httpClient = createJobHttpClient(config);

  const scraper = new IsroScraper({
    listingUrl: config.scraper.isroSpacecraftListingUrl,
    concurrency: config.scraper.concurrency,
    httpClient,
  });

  const repository = new JsonMissionsRepository({
    rawDir: config.paths.rawDir,
    processedDir: config.paths.processedDir,
    overridesDir: config.paths.overridesDir,
  });

  console.info(
    `[anantam] Starting ISRO Spacecraft Missions scrape from ${config.scraper.isroSpacecraftListingUrl}`
  );

  const { dataset, report } = await runIsroScrapeJob({
    listingUrl: config.scraper.isroSpacecraftListingUrl,
    scraper,
    repository,
    allowCountDrop,
  });

  console.info(
    `[anantam] Scrape complete: ${dataset.totalRecords} missions saved (${report.succeededDetailUrls}/${report.uniqueDetailUrls} detail pages succeeded, ${report.failedUrls.length} failed).`
  );

  if (report.failedUrls.length > 0) {
    console.warn(
      `[anantam] Failed URLs recorded in ${repository.paths.reportFilePath}:`,
      report.failedUrls.map((f) => `${f.url} (${f.error})`)
    );
  }
}

runCliJob('ISRO scrape job', main);
