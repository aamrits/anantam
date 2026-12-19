import { loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchGeomagneticStormsJob } from './fetch-space-events.job';

async function main(): Promise<void> {
  const config = loadConfig();
  const httpClient = createJobHttpClient(config, { rateLimitMs: 0 });

  const { dataset, changed } = await runFetchGeomagneticStormsJob({
    processedDir: config.paths.processedDir,
    fetchText: async (url) => (await httpClient.getText(url)).body,
  });

  console.info(
    `[anantam] Geomagnetic storm forecast: issued="${dataset.issuedAt}", maxExpectedKp=${dataset.maxExpectedKp}, severity=${dataset.stormSeverity}, fileUpdated=${changed}`
  );
}

runCliJob('fetch:geomagnetic-storms', main);
