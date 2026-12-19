import type { FastifyReply, FastifyRequest } from 'fastify';
import { launchesQuerySchema } from '../schemas/launch.schema';
import type { LaunchesService } from '../services/launches.service';
import { sendWithEtag } from '../utils/http';

const LAUNCHES_CACHE_CONTROL =
  'public, s-maxage=3600, stale-while-revalidate=86400';

export function createLaunchesController(launchesService: LaunchesService) {
  return {
    async listLaunches(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const query = launchesQuerySchema.parse(request.query ?? {});
      const etag = launchesService.computeEtag(query);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl: LAUNCHES_CACHE_CONTROL,
        getBody: () => launchesService.listLaunches(query, etag).response,
      });
    },
  };
}
