/** Who did something and from where. Built per request and passed to services for auditing. */
export interface RequestContext {
  actorId: string | null;
  actorEmail: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  /** Refresh-token family of the current session, when authenticated. */
  sessionId?: string | null;
  /** Set when the request was made with an API key; the actor is the user who created it. */
  apiKey?: { id: string; name: string; prefix: string } | null;
}

export const systemContext: RequestContext = {
  actorId: null,
  actorEmail: 'system',
  ipAddress: null,
  userAgent: null,
  requestId: null,
};
