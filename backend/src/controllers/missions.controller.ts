import type { FastifyReply, FastifyRequest } from 'fastify';
import type { MissionsService } from '../services/missions.service';
import { missionsQuerySchema } from '../schemas/missions-query.schema';
import { sendWithEtag } from '../utils/http';

const MISSIONS_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=600';

export function createMissionsController(missionsService: MissionsService) {
  return {
    async listMissions(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const query = missionsQuerySchema.parse(request.query ?? {});
      const etag = missionsService.computeEtag(query);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: MISSIONS_CACHE_CONTROL,
        getBody: () => missionsService.listMissions(query, etag).response,
      });
    },
  };
}
