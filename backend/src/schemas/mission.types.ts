export interface MissionImage {
  url: string;
  alt: string | null;
  attribution: string | null;
}

export interface MissionOrbit {
  summary: string | null;
  type: string | null;
  inclination: string | null;
}

export interface SpacecraftMission {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  launchDate: string | null;
  launchDateRaw: string | null;
  launchYear: number | null;
  launchVehicle: string | null;
  launchLocation: string | null;
  missionLife: string | null;
  missionStatus: string | null;
  launchMass: string | null;
  launchMassKg: number | null;
  powerWatts: number | null;
  payloads: string[];
  orbit: MissionOrbit;
  images: MissionImage[];
  specifications: Record<string, string>;
  sourceUrl: string;
  listingUrl: string;
  additionalDescription?: string | null;
}

export interface IsroMissionsDataset {
  source: 'isro-spacecraft-missions';
  fetchedAt: string;
  totalRecords: number;
  missions: SpacecraftMission[];
}

export type MissionOverrideEntry = Partial<
  Omit<SpacecraftMission, 'id' | 'orbit'>
> & {
  orbit?: Partial<MissionOrbit>;
};

export type MissionOverridesMap = Record<string, MissionOverrideEntry>;

export interface ListingSpacecraftRow {
  serialNumber: string | null;
  name: string;
  category: string | null;
  detailUrl: string | null;
  launchDateRaw: string | null;
  launchVehicle: string | null;
  statusRaw: string | null;
}

export interface ParsedDetailPage {
  url: string;
  title: string | null;
  description: string | null;
  launchDateRaw: string | null;
  launchVehicle: string | null;
  launchLocation: string | null;
  category: string | null;
  missionLife: string | null;
  launchMass: string | null;
  power: string | null;
  payloads: string[];
  orbitSummary: string | null;
  orbitType: string | null;
  inclination: string | null;
  images: MissionImage[];
  specifications: Record<string, string>;
}

export interface FailedScrapeUrl {
  url: string;
  stage: 'listing' | 'detail';
  statusCode?: number;
  error: string;
  attempts: number;
}

export interface IngestionReport {
  startedAt: string;
  completedAt: string;
  listingUrl: string;
  discoveredRows: number;
  uniqueDetailUrls: number;
  succeededDetailUrls: number;
  failedUrls: FailedScrapeUrl[];
  totalMissionsProduced: number;
  datasetUpdated: boolean;
  notes: string[];
}
