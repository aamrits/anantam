import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export function hashJson(value: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex')
    .slice(0, 24);
}

export function formatEtag(hash: string): string {
  return `"${hash}"`;
}

export function isIfNoneMatchSatisfied(
  ifNoneMatchHeader: string | string[] | undefined,
  currentEtag: string
): boolean {
  if (!ifNoneMatchHeader) {
    return false;
  }

  const raw = Array.isArray(ifNoneMatchHeader)
    ? ifNoneMatchHeader.join(',')
    : ifNoneMatchHeader;

  return raw
    .split(',')
    .map((tag) => tag.trim())
    .some(
      (tag) =>
        tag === '*' ||
        tag === currentEtag ||
        tag === `W/${currentEtag}`
    );
}

export function sendWithEtag<T>(
  request: FastifyRequest,
  reply: FastifyReply,
  options: {
    etag: string;
    cacheControl: string;
    getBody: () => T;
  }
): FastifyReply {
  reply.header('ETag', options.etag);
  reply.header('Cache-Control', options.cacheControl);

  if (isIfNoneMatchSatisfied(request.headers['if-none-match'], options.etag)) {
    return reply.status(304).send();
  }

  return reply.status(200).send(options.getBody());
}
