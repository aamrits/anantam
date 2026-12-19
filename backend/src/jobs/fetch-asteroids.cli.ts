import { loadConfig } from '../config';
import { createJobHttpClient, runCliJob } from './cli-runner';
import { runFetchAsteroidsJob } from './fetch-asteroids.job';

function redactApiKey(message: string): string {
  return message.replace(/api_key=[^&\s]+/gi, 'api_key=***');
}

async function main(): Promise<void> {
  const config = loadConfig();
  const apiKey = config.nasaApiKey ?? 'DEMO_KEY';

  if (apiKey === 'DEMO_KEY') {
    console.warn(
      '[anantam] Warning: NASA_API_KEY is not set; using DEMO_KEY (limited to ~30 req/hr and 50 req/day per IP).'
    );
  }

  const httpClient = createJobHttpClient(config, { rateLimitMs: 0 });

  const report = await runFetchAsteroidsJob({
    processedDir: config.paths.processedDir,
    apiKey,
    fetchJson: async (url) => {
      const res = await httpClient.getText(url);
      return JSON.parse(res.body) as unknown;
    },
  });

  console.info(
    `[anantam] Asteroids summary: date=${report.date}, count=${report.summary.count}, hazardousCount=${report.summary.hazardousCount}, closerThanMoonCount=${report.summary.closerThanMoonCount}`
  );
}

runCliJob('fetch:asteroids', main, redactApiKey);
