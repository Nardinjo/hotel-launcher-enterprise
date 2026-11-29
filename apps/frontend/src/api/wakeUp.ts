import type { WakeUpAlarm, WakeUpAlarmInput } from '@hle/shared';
import { api } from './client';

export const wakeUpApi = {
  list: (hotelId: string) => api.get<WakeUpAlarm[]>(`/hotels/${hotelId}/wake-up-alarms`).then((r) => r.data),
  set: (hotelId: string, roomId: string, body: WakeUpAlarmInput) => api.put<WakeUpAlarm>(`/hotels/${hotelId}/rooms/${roomId}/wake-up-alarm`, body).then((r) => r.data),
  clear: (hotelId: string, roomId: string) => api.delete(`/hotels/${hotelId}/rooms/${roomId}/wake-up-alarm`).then(() => undefined),
};
