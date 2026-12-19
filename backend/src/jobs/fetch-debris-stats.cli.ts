import { loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchDebrisStatsJob } from './fetch-debris-stats.job';

async function main(): Promise<void> {
  const config = loadConfig();
  const httpClient = createJobHttpClient(config, { rateLimitMs: 0 });

  const { dataset, changed } = await runFetchDebrisStatsJob({
    processedDir: config.paths.processedDir,
    fetchHtml: async (url) => (await httpClient.getText(url)).body,
  });

  console.info(
    `[anantam] Debris stats summary: asOf=${dataset.asOf}, tracked=${dataset.tracked}, stillInSpace=${dataset.stillInSpace}, functioning=${dataset.functioning}, totalMassTonnes=${dataset.totalMassTonnes}, fileUpdated=${changed}`
  );
}

runCliJob('fetch:debris-stats', main);
