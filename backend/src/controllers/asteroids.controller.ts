import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AsteroidsService } from '../services/asteroids.service';
import { sendWithEtag } from '../utils/http';

const ASTEROIDS_CACHE_CONTROL =
  'public, s-maxage=1800, stale-while-revalidate=86400';

export function createAsteroidsController(asteroidsService: AsteroidsService) {
  return {
    async getAsteroids(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const etag = asteroidsService.computeEtag();

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: ASTEROIDS_CACHE_CONTROL,
        getBody: () => asteroidsService.getReport(etag).response,
      });
    },
  };
}
