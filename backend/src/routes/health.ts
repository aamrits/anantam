import type { FastifyInstance } from 'fastify';
import { getHealthHandler } from '../controllers/health.controller';

export async function healthRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/health', getHealthHandler);
}
