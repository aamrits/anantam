import type { FastifyInstance } from 'fastify';
import { createSpaceEventsController } from '../controllers/space-events.controller';
import type { SpaceEventsService } from '../services/space-events.service';

export interface SpaceEventsRoutesOptions {
  spaceEventsService: SpaceEventsService;
}

export async function spaceEventsRoutes(
  fastify: FastifyInstance,
  options: SpaceEventsRoutesOptions
): Promise<void> {
  const controller = createSpaceEventsController(options.spaceEventsService);

  fastify.get('/space-events', controller.getSpaceEvents);
}
