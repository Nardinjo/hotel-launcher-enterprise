import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MessageInput, MessageListParams, MessageTemplateInput } from '@hle/shared';
import { messagesApi } from '../api/messages';

export const messageKeys = {
  all: ['messages'] as const,
  list: (p: MessageListParams) => ['messages', 'list', p] as const,
  detail: (id: string) => ['messages', 'detail', id] as const,
  recipients: (id: string) => ['messages', 'recipients', id] as const,
  templates: ['messages', 'templates'] as const,
};

/** Delivery and reads change on the TVs, so open views refresh every few seconds. */
const LIVE_MS = 5_000;

export const useMessages = (p: MessageListParams) =>
  useQuery({ queryKey: messageKeys.list(p), queryFn: () => messagesApi.list(p), placeholderData: keepPreviousData, refetchInterval: LIVE_MS * 3 });
export const useMessage = (id: string | null) =>
  useQuery({ queryKey: messageKeys.detail(id ?? ''), queryFn: () => messagesApi.get(id!), enabled: !!id, refetchInterval: LIVE_MS });
export const useMessageRecipients = (id: string | null) =>
  useQuery({ queryKey: messageKeys.recipients(id ?? ''), queryFn: () => messagesApi.recipients(id!), enabled: !!id, refetchInterval: LIVE_MS });
export const useMessageTemplates = (enabled = true) => useQuery({ queryKey: messageKeys.templates, queryFn: messagesApi.templates, enabled });

export function useMessageMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: messageKeys.all });
  return {
    send: useMutation({ mutationFn: (b: MessageInput) => messagesApi.send(b), onSuccess: done }),
    withdraw: useMutation({ mutationFn: (id: string) => messagesApi.withdraw(id), onSuccess: done }),
    createTemplate: useMutation({ mutationFn: (b: MessageTemplateInput) => messagesApi.createTemplate(b), onSuccess: done }),
    updateTemplate: useMutation({ mutationFn: ({ id, body }: { id: string; body: MessageTemplateInput }) => messagesApi.updateTemplate(id, body), onSuccess: done }),
    removeTemplate: useMutation({ mutationFn: (id: string) => messagesApi.removeTemplate(id), onSuccess: done }),
  };
}
