import type { GuestMessage, MessageInput, MessageListParams, MessageRecipient, MessageTemplate, MessageTemplateInput, Paginated } from '@hle/shared';
import { api } from './client';

export const messagesApi = {
  list: (p: MessageListParams) => api.get<Paginated<GuestMessage>>('/messages', { params: p }).then((r) => r.data),
  get: (id: string) => api.get<GuestMessage>(`/messages/${id}`).then((r) => r.data),
  recipients: (id: string) => api.get<MessageRecipient[]>(`/messages/${id}/recipients`).then((r) => r.data),
  send: (b: MessageInput) => api.post<GuestMessage>('/messages', b).then((r) => r.data),
  withdraw: (id: string) => api.post<GuestMessage>(`/messages/${id}/withdraw`).then((r) => r.data),
  templates: () => api.get<MessageTemplate[]>('/messages/templates').then((r) => r.data),
  createTemplate: (b: MessageTemplateInput) => api.post<MessageTemplate>('/messages/templates', b).then((r) => r.data),
  updateTemplate: (id: string, b: MessageTemplateInput) => api.put<MessageTemplate>(`/messages/templates/${id}`, b).then((r) => r.data),
  removeTemplate: (id: string) => api.delete(`/messages/templates/${id}`).then(() => undefined),
};
