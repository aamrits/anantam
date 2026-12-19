/**
 * Centralized registry of external data source URLs used by Anantam ingestion jobs.
 */
export const EXTERNAL_SOURCES = {
  isro: {
    baseUrl: 'https://www.isro.gov.in',
    spacecraftMissionsUrl: 'https://www.isro.gov.in/SpacecraftMissions.html',
    launchMissionsUrl: 'https://www.isro.gov.in/LaunchMissions.html',
  },
  nasa: {
    neowsSourceUrl: 'https://api.nasa.gov/',
    neowsFeedUrl: 'https://api.nasa.gov/neo/rest/v1/feed',
    futureEclipsesUrl: 'https://science.nasa.gov/eclipses/future-eclipses/',
    imagesLibraryUrl: 'https://images.nasa.gov/',
    imagesApiSearchUrl: 'https://images-api.nasa.gov/search',
  },
  noaa: {
    forecastPageUrl: 'https://www.spaceweather.gov/products/3-day-forecast',
    forecastTextUrl: 'https://services.swpc.noaa.gov/text/3-day-forecast.txt',
  },
  imo: {
    meteorCalendarUrl: 'https://www.imo.net/calendar/',
  },
  esa: {
    discosStatsUrl: 'https://sdup.esoc.esa.int/discosweb/statistics/',
    environmentReport2026Url:
      'https://www.esa.int/articles/esa-space-environment-report-2026',
  },
} as const;
