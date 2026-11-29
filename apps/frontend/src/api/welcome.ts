import type { GeocodeResult, TemperatureUnit, WeatherReport, WelcomeScreen, WelcomeScreenSettings } from '@hle/shared';
import { api } from './client';

export const welcomeApi = {
  get: (hotelId: string) => api.get<WelcomeScreen>(`/hotels/${hotelId}/welcome`).then((r) => r.data),
  update: (hotelId: string, settings: WelcomeScreenSettings) => api.put<WelcomeScreen>(`/hotels/${hotelId}/welcome`, settings).then((r) => r.data),
  weather: (p: { latitude: number; longitude: number; unit: TemperatureUnit }) => api.get<WeatherReport>('/welcome/weather', { params: p }).then((r) => r.data),
  geocode: (q: string) => api.get<GeocodeResult[]>('/welcome/geocode', { params: { q } }).then((r) => r.data),
};
