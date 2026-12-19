import type { FastifyReply, FastifyRequest } from 'fastify';
import { spaceEventsQuerySchema } from '../schemas/space-events.schema';
import type { SpaceEventsService } from '../services/space-events.service';
import { sendWithEtag } from '../utils/http';

export function createSpaceEventsController(
  spaceEventsService: SpaceEventsService
) {
  return {
    async getSpaceEvents(
      request: FastifyRequest,
      reply: FastifyReply
    ): Promise<FastifyReply> {
      const { type } = spaceEventsQuerySchema.parse(request.query ?? {});
      const etag = spaceEventsService.computeEtag(type);
      const cacheControl = spaceEventsService.getCacheControl(type);

      return sendWithEtag(request, reply, {
        etag,
        cacheControl,
        getBody: () => spaceEventsService.getEventsByType(type, etag).response,
      });
    },
  };
}
