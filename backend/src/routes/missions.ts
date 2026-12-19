import type { FastifyInstance } from 'fastify';
import { createMissionsController } from '../controllers/missions.controller';
import type { MissionsService } from '../services/missions.service';

export interface MissionsRoutesOptions {
  missionsService: MissionsService;
}

export async function missionsRoutes(
  fastify: FastifyInstance,
  options: MissionsRoutesOptions
): Promise<void> {
  const controller = createMissionsController(options.missionsService);

  fastify.get('/missions', controller.listMissions);
}
