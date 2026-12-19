import type { FastifyInstance } from 'fastify';
import { createAsteroidsController } from '../controllers/asteroids.controller';
import type { AsteroidsService } from '../services/asteroids.service';

export interface AsteroidsRoutesOptions {
  asteroidsService: AsteroidsService;
}

export async function asteroidsRoutes(
  fastify: FastifyInstance,
  options: AsteroidsRoutesOptions
): Promise<void> {
  const controller = createAsteroidsController(options.asteroidsService);

  fastify.get('/asteroids', controller.getAsteroids);
}
