import { weatherCondition, type GeocodeResult, type TemperatureUnit, type WeatherReport } from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';
import { TtlCache } from '../utils/ttl-cache.js';

/** Weather changes slowly; every TV of every hotel at one place shares one request per half hour. */
export const WEATHER_TTL_MS = 30 * 60_000;
/** When Open-Meteo cannot be reached, the last report is shown for this long rather than nothing. */
export const WEATHER_STALE_MS = 6 * 60 * 60_000;
const REQUEST_TIMEOUT_MS = 8_000;

const unavailable = () => new AppError(503, 'WEATHER_UNAVAILABLE', 'The weather service cannot be reached right now');

interface ForecastResponse {
  current?: { time?: number; temperature_2m?: number; weather_code?: number; is_day?: number };
  daily?: { temperature_2m_max?: (number | null)[]; temperature_2m_min?: (number | null)[] };
}

interface GeocodingResponse {
  results?: { name?: string; latitude?: number; longitude?: number; country?: string; admin1?: string; timezone?: string }[];
}

async function getJson<T>(url: URL): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url.host}`);
  return (await res.json()) as T;
}

/** Rounded to about a kilometre: hotels next door share a cache entry, and a forecast is no finer anyway. */
const placeKey = (latitude: number, longitude: number, unit: TemperatureUnit) => `${latitude.toFixed(2)},${longitude.toFixed(2)},${unit}`;

/** Current weather from Open-Meteo (free, no API key), cached on the server. */
export class WeatherService {
  private readonly cache = new TtlCache<string, WeatherReport>(WEATHER_TTL_MS, 5_000);
  private readonly lastGood = new Map<string, { at: number; report: WeatherReport }>();

  async current(latitude: number, longitude: number, unit: TemperatureUnit): Promise<WeatherReport> {
    const key = placeKey(latitude, longitude, unit);
    try {
      const report = await this.cache.get(key, () => this.fetchCurrent(latitude, longitude, unit));
      this.lastGood.set(key, { at: Date.now(), report });
      return report;
    } catch (err) {
      const last = this.lastGood.get(key);
      if (last && Date.now() - last.at < WEATHER_STALE_MS) return last.report;
      logger.warn({ err, place: key }, 'Weather request failed');
      throw unavailable();
    }
  }

  private async fetchCurrent(latitude: number, longitude: number, unit: TemperatureUnit): Promise<WeatherReport> {
    const url = new URL('/v1/forecast', env.WEATHER_API_URL);
    url.search = new URLSearchParams({
      latitude: latitude.toFixed(4),
      longitude: longitude.toFixed(4),
      current: 'temperature_2m,weather_code,is_day',
      daily: 'temperature_2m_max,temperature_2m_min',
      timezone: 'auto',
      forecast_days: '1',
      timeformat: 'unixtime',
      temperature_unit: unit,
    }).toString();
    const body = await getJson<ForecastResponse>(url);
    const c = body.current;
    if (typeof c?.temperature_2m !== 'number' || typeof c.weather_code !== 'number') throw new Error('Forecast without current weather');
    const round = (v: number | null | undefined) => (typeof v === 'number' ? Math.round(v) : null);
    return {
      temperature: Math.round(c.temperature_2m),
      high: round(body.daily?.temperature_2m_max?.[0]),
      low: round(body.daily?.temperature_2m_min?.[0]),
      unit,
      condition: weatherCondition(c.weather_code),
      isDay: c.is_day !== 0,
      observedAt: new Date(typeof c.time === 'number' ? c.time * 1000 : Date.now()).toISOString(),
    };
  }

  /** Places matching a name, for setting a hotel's weather location. */
  async geocode(query: string, language: string): Promise<GeocodeResult[]> {
    const url = new URL('/v1/search', env.GEOCODING_API_URL);
    url.search = new URLSearchParams({ name: query, count: '8', language, format: 'json' }).toString();
    let body: GeocodingResponse;
    try {
      body = await getJson<GeocodingResponse>(url);
    } catch (err) {
      logger.warn({ err }, 'Geocoding request failed');
      throw unavailable();
    }
    return (body.results ?? []).flatMap((r) =>
      typeof r.latitude === 'number' && typeof r.longitude === 'number' && r.name
        ? [{ name: r.name, label: [r.name, r.admin1 !== r.name ? r.admin1 : null, r.country].filter(Boolean).join(', '), latitude: r.latitude, longitude: r.longitude, timezone: r.timezone ?? null }]
        : [],
    );
  }

  /** For tests. */
  clear(): void {
    this.cache.clear();
    this.lastGood.clear();
  }
}

export const weatherService = new WeatherService();
