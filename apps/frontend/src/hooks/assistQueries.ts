import { useCallback, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistAck, AssistFrameEvent, AssistKey, AssistSession } from '@hle/shared';
import { assistApi, type AssistListParams } from '../api/assist';
import { useAdminSocket } from './useAdminSocket';

export const assistKeys = {
  all: ['assist'] as const,
  list: (p: AssistListParams) => ['assist', 'list', p] as const,
  session: (id: string) => ['assist', 'session', id] as const,
};

export const useAssistSessions = (p: AssistListParams) =>
  useQuery({ queryKey: assistKeys.list(p), queryFn: () => assistApi.list(p), placeholderData: keepPreviousData });
export const useAssistSession = (id: string) => useQuery({ queryKey: assistKeys.session(id), queryFn: () => assistApi.get(id) });

export function useAssistMutations() {
  const qc = useQueryClient();
  const store = (s: AssistSession) => {
    qc.setQueryData(assistKeys.session(s.id), s);
    void qc.invalidateQueries({ queryKey: ['assist', 'list'] });
  };
  return {
    screenshot: useMutation({ mutationFn: (deviceId: string) => assistApi.screenshot(deviceId) }),
    start: useMutation({ mutationFn: (deviceId: string) => assistApi.start(deviceId), onSuccess: store }),
    end: useMutation({ mutationFn: (id: string) => assistApi.end(id), onSuccess: store }),
    collectLogs: useMutation({ mutationFn: (id: string) => assistApi.collectLogs(id), onSuccess: store }),
    downloadLogs: useMutation({ mutationFn: (id: string) => assistApi.downloadLogs(id) }),
  };
}

export interface LiveFrame {
  url: string;
  width: number;
  height: number;
  at: string;
}

/**
 * Watches a session live over the admin socket: session changes update the query cache and each
 * frame becomes an image URL. `press` sends a key and resolves with the TV's answer.
 */
export function useAssistLive(sessionId: string, enabled: boolean) {
  const { socket, connected } = useAdminSocket();
  const qc = useQueryClient();
  const [frame, setFrame] = useState<LiveFrame | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);
  // Only a connection that was up and dropped counts as lost; the first connect is not.
  const [wasConnected, setWasConnected] = useState(connected);
  useEffect(() => {
    if (connected) setWasConnected(true);
  }, [connected]);

  useEffect(() => {
    if (!enabled || !connected) return;
    const onSession = (s: AssistSession) => {
      if (s.id !== sessionId) return;
      qc.setQueryData(assistKeys.session(s.id), s);
      void qc.invalidateQueries({ queryKey: ['assist', 'list'] });
    };
    const onFrame = (f: AssistFrameEvent) => {
      if (f.sessionId !== sessionId) return;
      const url = URL.createObjectURL(new Blob([f.image], { type: 'image/jpeg' }));
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setFrame({ url, width: f.width, height: f.height, at: f.at });
    };
    socket.on('assist:session', onSession);
    socket.on('assist:frame', onFrame);
    socket
      .timeout(10_000)
      .emitWithAck('assist:join', { sessionId })
      .then((r) => setJoinError(r.ok ? null : (r.error ?? 'Could not watch this session')))
      .catch(() => setJoinError('The server did not answer. Retrying when the connection is back.'));
    return () => {
      socket.off('assist:session', onSession);
      socket.off('assist:frame', onFrame);
      socket.emit('assist:leave', { sessionId });
    };
  }, [socket, connected, enabled, sessionId, qc]);

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const press = useCallback(
    (key: AssistKey): Promise<AssistAck> =>
      socket.timeout(8_000).emitWithAck('assist:key', { sessionId, key }).catch(() => ({ ok: false, error: 'The TV did not answer in time' })),
    [socket, sessionId],
  );

  return { frame, joinError, connected, lost: wasConnected && !connected, press };
}
