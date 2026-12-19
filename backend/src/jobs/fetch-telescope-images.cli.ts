import { loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchTelescopeImagesJob } from './fetch-telescope-images.job';

async function main(): Promise<void> {
  const config = loadConfig();
  const httpClient = createJobHttpClient(config, { rateLimitMs: 300 });

  const { summary } = await runFetchTelescopeImagesJob({
    processedDir: config.paths.processedDir,
    overridesDir: config.paths.overridesDir,
    maxImagesPerTelescope: 25,
    fetchJson: async (url) => {
      const res = await httpClient.getText(url);
      return JSON.parse(res.body) as unknown;
    },
  });

  console.info(
    `[anantam] Telescope images summary: counts=${JSON.stringify(summary.countsByTelescope)}, failed=${summary.failedTelescopes.length}, fileUpdated=${summary.changed}`
  );

  if (summary.failedTelescopes.length > 0) {
    console.warn(
      '[anantam] Some telescope queries failed (previous images preserved where available):',
      summary.failedTelescopes
    );
  }
}

runCliJob('fetch:telescope-images', main);
