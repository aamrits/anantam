import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DebrisService } from '../services/debris.service';
import { sendWithEtag } from '../utils/http';

const DEBRIS_CACHE_CONTROL =
  'public, s-maxage=86400, stale-while-revalidate=604800';

export function createDebrisController(debrisService: DebrisService) {
  return {
    async getDebrisStats(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const etag = debrisService.computeEtag();

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: DEBRIS_CACHE_CONTROL,
        getBody: () => debrisService.getStats().response,
      });
    },
  };
}
