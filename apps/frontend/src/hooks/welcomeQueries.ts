import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TemperatureUnit, WelcomeScreenSettings } from '@hle/shared';
import { welcomeApi } from '../api/welcome';

export const welcomeKeys = {
  screen: (hotelId: string) => ['welcome', hotelId] as const,
  weather: (latitude: number, longitude: number, unit: TemperatureUnit) => ['welcome', 'weather', latitude, longitude, unit] as const,
  geocode: (q: string) => ['welcome', 'geocode', q] as const,
};

export const useWelcomeScreen = (hotelId: string) => useQuery({ queryKey: welcomeKeys.screen(hotelId), queryFn: () => welcomeApi.get(hotelId) });

/** Current weather for the preview; the server caches it, so this is cheap. */
export const useWeather = (place: { latitude: number | null; longitude: number | null; unit: TemperatureUnit }, enabled: boolean) =>
  useQuery({
    queryKey: welcomeKeys.weather(place.latitude ?? 0, place.longitude ?? 0, place.unit),
    queryFn: () => welcomeApi.weather({ latitude: place.latitude!, longitude: place.longitude!, unit: place.unit }),
    enabled: enabled && place.latitude !== null && place.longitude !== null,
    staleTime: 10 * 60_000,
    retry: false,
  });

export const useGeocode = (q: string) =>
  useQuery({ queryKey: welcomeKeys.geocode(q), queryFn: () => welcomeApi.geocode(q), enabled: q.trim().length >= 2, staleTime: 60 * 60_000, retry: false });

export function useWelcomeMutation(hotelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: WelcomeScreenSettings) => welcomeApi.update(hotelId, settings),
    onSuccess: (data) => qc.setQueryData(welcomeKeys.screen(hotelId), data),
  });
}

/** Creates, renews (on: true) or switches off (on: false) the web welcome page link for Samsung and LG TVs. */
export function useWebPageMutation(hotelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => (on ? welcomeApi.renewWebPage(hotelId) : welcomeApi.removeWebPage(hotelId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: welcomeKeys.screen(hotelId) }),
  });
}
