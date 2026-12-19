import { EXTERNAL_SOURCES, loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchLaunchesJob } from './fetch-launches.job';

async function main(): Promise<void> {
  const config = loadConfig();
  const allowLowerCount = process.argv.includes('--force');
  const httpClient = createJobHttpClient(config, { rateLimitMs: 0 });

  const { summary } = await runFetchLaunchesJob({
    listingUrl: EXTERNAL_SOURCES.isro.launchMissionsUrl,
    processedDir: config.paths.processedDir,
    overridesDir: config.paths.overridesDir,
    allowLowerCount,
    fetchHtml: async (url) => {
      const res = await httpClient.getText(url);
      return res.body;
    },
  });

  for (const warning of summary.warnings) {
    console.warn(`[anantam] Warning: ${warning}`);
  }

  console.info(
    `[anantam] Launches summary: rowsFound=${summary.rowsFound}, rowsSkipped=${summary.rowsSkipped}, failuresDetected=${summary.failuresDetected}, overridesApplied=${summary.overridesApplied}, fileUpdated=${summary.changed}`
  );
}

runCliJob('fetch:launches', main);
