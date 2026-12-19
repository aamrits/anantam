import type { FastifyInstance } from 'fastify';
import { createLaunchesController } from '../controllers/launches.controller';
import type { LaunchesService } from '../services/launches.service';

export interface LaunchesRoutesOptions {
  launchesService: LaunchesService;
}

export async function launchesRoutes(
  fastify: FastifyInstance,
  options: LaunchesRoutesOptions
): Promise<void> {
  const controller = createLaunchesController(options.launchesService);

  fastify.get('/launches', controller.listLaunches);
}
