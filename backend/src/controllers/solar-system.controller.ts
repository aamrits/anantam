import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  solarSystemBodiesQuerySchema,
  solarSystemFactsQuerySchema,
} from '../schemas/solar-system.schema';
import type { SolarSystemService } from '../services/solar-system.service';
import { sendWithEtag } from '../utils/http';

const SOLAR_SYSTEM_CACHE_CONTROL =
  'public, s-maxage=86400, stale-while-revalidate=604800';

export function createSolarSystemController(
  solarSystemService: SolarSystemService
) {
  return {
    async listBodies(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const query = solarSystemBodiesQuerySchema.parse(request.query ?? {});
      const etag = solarSystemService.computeBodiesEtag(query);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: SOLAR_SYSTEM_CACHE_CONTROL,
        getBody: () => solarSystemService.listBodies(query, etag).response,
      });
    },

    async getBodyById(
      request: FastifyRequest<{ Params: { id: string } }>,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const { id } = request.params;
      const { body, etag } = solarSystemService.getBodyById(id);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: SOLAR_SYSTEM_CACHE_CONTROL,
        getBody: () => body,
      });
    },

    async listFacts(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const query = solarSystemFactsQuerySchema.parse(request.query ?? {});
      const etag = solarSystemService.computeFactsEtag(query);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: SOLAR_SYSTEM_CACHE_CONTROL,
        getBody: () => solarSystemService.listFacts(query, etag).response,
      });
    },
  };
}
