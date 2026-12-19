import type { FastifyInstance } from 'fastify';
import { createDebrisController } from '../controllers/debris.controller';
import type { DebrisService } from '../services/debris.service';

export interface DebrisRoutesOptions {
  debrisService: DebrisService;
}

export async function debrisRoutes(
  fastify: FastifyInstance,
  options: DebrisRoutesOptions
): Promise<void> {
  const controller = createDebrisController(options.debrisService);

  fastify.get('/debris/stats', controller.getDebrisStats);
}
