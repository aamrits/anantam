import path from 'node:path';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('applies sensible defaults when env vars are omitted', () => {
    const config = loadConfig({});

    expect(config.nodeEnv).toBe('development');
    expect(config.host).toBe('0.0.0.0');
    expect(config.port).toBe(3001);
    expect(config.paths.dataDir).toBe(path.join(config.paths.backendRoot, 'data'));
    expect(config.scraper.isroSpacecraftListingUrl).toBe(
      'https://www.isro.gov.in/SpacecraftMissions.html'
    );
  });

  it('throws a descriptive error when PORT is invalid', () => {
    expect(() => loadConfig({ PORT: 'not-a-number' })).toThrow(
      'Invalid environment configuration'
    );
  });
});
