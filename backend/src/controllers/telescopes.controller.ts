import type { FastifyReply, FastifyRequest } from 'fastify';
import { telescopesQuerySchema } from '../schemas/telescope.schema';
import type { TelescopesService } from '../services/telescopes.service';
import { sendWithEtag } from '../utils/http';

const TELESCOPES_CACHE_CONTROL =
  'public, s-maxage=86400, stale-while-revalidate=604800';

export function createTelescopesController(
  telescopesService: TelescopesService
) {
  return {
    async listTelescopes(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const query = telescopesQuerySchema.parse(request.query ?? {});
      const etag = telescopesService.computeListEtag(query);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: TELESCOPES_CACHE_CONTROL,
        getBody: () => telescopesService.listTelescopes(query, etag).response,
      });
    },

    async getTelescopeById(
      request: FastifyRequest<{ Params: { id: string } }>,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const { id } = request.params;
      const { telescope, etag } = telescopesService.getTelescopeById(id);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: TELESCOPES_CACHE_CONTROL,
        getBody: () => telescope,
      });
    },
  };
}
