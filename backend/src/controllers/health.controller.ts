import type { FastifyReply, FastifyRequest } from 'fastify';
import type { HealthCheckResponse } from '../schemas/api.types';

/**
 * Responds with service health metadata for readiness/liveness checks.
 */
export async function getHealthHandler(
  _request: FastifyRequest,
  reply: FastifyReply
): Promise<HealthCheckResponse> {
  return reply.status(200).send({
    status: 'ok',
    service: 'anantam-backend',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  });
}
