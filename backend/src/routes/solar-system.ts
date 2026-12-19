import type { FastifyInstance } from 'fastify';
import { createSolarSystemController } from '../controllers/solar-system.controller';
import type { SolarSystemService } from '../services/solar-system.service';

export interface SolarSystemRoutesOptions {
  solarSystemService: SolarSystemService;
}

export async function solarSystemRoutes(
  fastify: FastifyInstance,
  options: SolarSystemRoutesOptions
): Promise<void> {
  const controller = createSolarSystemController(options.solarSystemService);

  fastify.get('/solar-system/bodies', controller.listBodies);
  fastify.get('/solar-system/bodies/:id', controller.getBodyById);
  fastify.get('/solar-system/facts', controller.listFacts);
}
