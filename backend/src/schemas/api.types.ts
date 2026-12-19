import type { MissionImage, MissionOrbit } from './mission.types';

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface HealthCheckResponse {
  status: 'ok';
  service: 'anantam-backend';
  timestamp: string;
  uptimeSeconds: number;
}

export interface MissionApiItem {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  launchDate: string | null;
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
  additionalDescription?: string | null;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  lastUpdated: string;
}

export interface MissionsListResponse {
  data: MissionApiItem[];
  meta: PaginationMeta;
}
