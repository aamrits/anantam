import type { FastifyInstance } from 'fastify';
import { createTelescopesController } from '../controllers/telescopes.controller';
import type { TelescopesService } from '../services/telescopes.service';

export interface TelescopesRoutesOptions {
  telescopesService: TelescopesService;
}

export async function telescopesRoutes(
  fastify: FastifyInstance,
  options: TelescopesRoutesOptions
): Promise<void> {
  const controller = createTelescopesController(options.telescopesService);

  fastify.get('/telescopes', controller.listTelescopes);
  fastify.get('/telescopes/:id', controller.getTelescopeById);
}
