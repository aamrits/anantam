import { loadConfig } from '../config';
import { JsonMissionsRepository } from '../repositories/missions.repository';

async function main(): Promise<void> {
  const config = loadConfig();
  const repository = new JsonMissionsRepository({
    rawDir: config.paths.rawDir,
    processedDir: config.paths.processedDir,
    overridesDir: config.paths.overridesDir,
  });

  const scraped = await repository.loadScrapedDataset();
  if (!scraped) {
    throw new Error(
      `Scraped dataset not found at ${repository.paths.processedFilePath}`
    );
  }

  const overrides = await repository.loadOverrides();
  const merged = await repository.getDataset();

  console.info(
    `[anantam] Validation passed: ${scraped.totalRecords} scraped missions, ${Object.keys(overrides).length} override entries, ${merged.totalRecords} merged missions.`
  );
}

main().catch((error) => {
  console.error('[anantam] Dataset validation failed:', error);
  process.exit(1);
});
