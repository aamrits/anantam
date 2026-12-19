import { loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchEclipsesJob } from './fetch-space-events.job';

async function main(): Promise<void> {
  const config = loadConfig();
  const httpClient = createJobHttpClient(config, { rateLimitMs: 0 });

  const { dataset, changed } = await runFetchEclipsesJob({
    processedDir: config.paths.processedDir,
    fetchText: async (url) => (await httpClient.getText(url)).body,
  });

  console.info(
    `[anantam] Solar eclipses: totalRecords=${dataset.totalRecords}, fileUpdated=${changed}`
  );
}

runCliJob('fetch:eclipses', main);
