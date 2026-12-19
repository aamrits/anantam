import type { FastifyInstance } from 'fastify';
import type { AsteroidsService } from '../services/asteroids.service';
import type { DebrisService } from '../services/debris.service';
import type { LaunchesService } from '../services/launches.service';
import type { MissionsService } from '../services/missions.service';
import type { SolarSystemService } from '../services/solar-system.service';
import type { SpaceEventsService } from '../services/space-events.service';
import type { TelescopesService } from '../services/telescopes.service';
import { asteroidsRoutes } from './asteroids';
import { debrisRoutes } from './debris';
import { healthRoutes } from './health';
import { launchesRoutes } from './launches';
import { missionsRoutes } from './missions';
import { solarSystemRoutes } from './solar-system';
import { spaceEventsRoutes } from './space-events';
import { telescopesRoutes } from './telescopes';

export interface RegisterRoutesDependencies {
  missionsService: MissionsService;
  launchesService: LaunchesService;
  asteroidsService: AsteroidsService;
  spaceEventsService: SpaceEventsService;
  solarSystemService: SolarSystemService;
  telescopesService: TelescopesService;
  debrisService: DebrisService;
}

export async function registerRoutes(
  fastify: FastifyInstance,
  deps: RegisterRoutesDependencies
): Promise<void> {
  await fastify.register(healthRoutes);
  await fastify.register(
    async (api) => {
      await api.register(missionsRoutes, {
        missionsService: deps.missionsService,
      });
      await api.register(launchesRoutes, {
        launchesService: deps.launchesService,
      });
      await api.register(asteroidsRoutes, {
        asteroidsService: deps.asteroidsService,
      });
      await api.register(spaceEventsRoutes, {
        spaceEventsService: deps.spaceEventsService,
      });
      await api.register(solarSystemRoutes, {
        solarSystemService: deps.solarSystemService,
      });
      await api.register(telescopesRoutes, {
        telescopesService: deps.telescopesService,
      });
      await api.register(debrisRoutes, {
        debrisService: deps.debrisService,
      });
    },
    { prefix: '/api' }
  );
}
