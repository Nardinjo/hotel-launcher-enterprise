import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';

/** Strong ETag of a JSON body, leaving out fields that change on every response (like generatedAt). */
export function jsonEtag(body: object, volatile: readonly string[] = []): string {
  const stable = volatile.length ? Object.fromEntries(Object.entries(body).filter(([k]) => !volatile.includes(k))) : body;
  return `"${createHash('sha256').update(JSON.stringify(stable)).digest('base64url').slice(0, 27)}"`;
}

/**
 * Sends JSON that clients may keep and revalidate: with an ETag, and `no-cache` so they always ask.
 * A client that already has this version (If-None-Match) gets 304 and no body; TVs re-fetch their
 * settings on every change notice, and most of those find nothing new for them.
 */
export function sendRevalidatable(req: Request, res: Response, body: object, volatile: readonly string[] = []): void {
  const etag = jsonEtag(body, volatile);
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  const sent = req.headers['if-none-match'];
  if (sent && sent.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
    res.status(304).end();
    return;
  }
  res.json(body);
}
