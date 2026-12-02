/**
 * Welcome screen: the branded screen a hotel TV shows at power-on, set up per hotel in the web
 * admin. It builds on the hotel's guest settings (welcome message, Wi-Fi, check-out time, phone,
 * languages, logo and theme) and adds the photo, weather, tiles, promotions and power-on media.
 */
import type { LocalClock } from './media.js';
import { addDays } from './analytics.js';
import { minuteOfDay } from './media.js';

/** Text in each guest language, keyed by language code ("en", "de"). */
export type Translations = Record<string, string>;

export const WELCOME_SHOW_ON = ['every_power_on', 'new_guest', 'never'] as const;
/**
 * `every_power_on`: whenever the TV is switched on (and after a restart).
 * `new_guest`: once per stay, the first time the TV is switched on after check-in.
 * `never`: no welcome screen at power-on; the guest menu on the home screen still uses these settings.
 */
export type WelcomeShowOn = (typeof WELCOME_SHOW_ON)[number];

export const WIFI_SECURITY = ['WPA', 'WEP', 'nopass'] as const;
export type WifiSecurity = (typeof WIFI_SECURITY)[number];

export const TEMPERATURE_UNITS = ['celsius', 'fahrenheit'] as const;
export type TemperatureUnit = (typeof TEMPERATURE_UNITS)[number];

/** `about`: about the hotel. `hotel_info`: practical information. `dining`: the restaurant menu. */
export const WELCOME_TILE_KINDS = ['about', 'hotel_info', 'dining', 'spa', 'nearby', 'custom'] as const;
export type WelcomeTileKind = (typeof WELCOME_TILE_KINDS)[number];

export const INTRO_MODES = ['none', 'video', 'music'] as const;
/** What plays at power-on: nothing, a short video before the welcome screen, or music under it. */
export type IntroMode = (typeof INTRO_MODES)[number];

export const WELCOME_LIMITS = {
  tiles: 10,
  tileItems: 60,
  promotions: 20,
  title: 80,
  text: 2000,
  itemName: 120,
  itemDescription: 300,
  price: 30,
  phone: 40,
  extension: 20,
  location: 120,
  introSeconds: { min: 5, max: 600 },
  /** QR codes on one tile's page, e.g. "Book a table" and "Full menu". */
  tileLinks: 2,
  url: 500,
  openingSeconds: { min: 2, max: 10 },
  tagline: 60,
  /** Seasonal welcomes, e.g. Christmas, New Year and Easter. */
  seasons: 6,
} as const;

export interface WelcomeTileItem {
  name: Translations;
  description: Translations;
  /** Free text, so "€12", "12.00" and "Free" all work. */
  price: string;
}

export interface WelcomeTile {
  /** Stable id made by the web admin, so the TV can keep its place between updates. */
  id: string;
  kind: WelcomeTileKind;
  enabled: boolean;
  /** Empty for a built-in kind uses the kind's own name in each language. */
  title: Translations;
  body: Translations;
  imageAssetId: string | null;
  /** Menu or price list, e.g. room service dishes or spa treatments. */
  items: WelcomeTileItem[];
  /** QR codes on the tile's page that open a web address on the guest's phone. */
  links: WelcomeTileLink[];
}

/** A QR code on a tile's page, e.g. "Book a table": the guest scans it and the address opens on their phone. */
export interface WelcomeTileLink {
  id: string;
  /** Show or hide the code on the TV without deleting it. */
  enabled: boolean;
  label: Translations;
  /** https:// address the code opens. */
  url: string;
}

/** A web address a QR code may carry: http(s) only, so a code never opens something else on the phone. */
export const isLinkUrl = (url: string): boolean => /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(url.trim());

/** The short screen with the hotel's name (and logo) when the TV is switched on. */
export interface OpeningSettings {
  enabled: boolean;
  /** Line under the name, e.g. "Hotel & Spa". */
  tagline: Translations;
  seconds: number;
}

/** The "Cast to this TV" card: how guests show their own phone's videos with the TV's built-in Chromecast. */
export interface CastSettings {
  enabled: boolean;
}

/**
 * "Welcome back" for a returning guest: the welcome screen greets a guest who has stayed at the
 * hotel before (an earlier stay under the same name) with this title and message.
 */
export interface ReturningWelcome {
  enabled: boolean;
  /** Small gold title over the name; empty uses the built-in "Welcome back". */
  title: Translations;
  /** Replaces the hotel's welcome message for returning guests. */
  message: Translations;
}

/** A welcome for a season, e.g. Christmas: between its dates the welcome screen shows its title, message and photo. */
export interface SeasonalWelcome {
  id: string;
  enabled: boolean;
  /** Small gold title over the name, e.g. "Season's greetings". */
  title: Translations;
  /** Replaces the hotel's welcome message between the dates. */
  message: Translations;
  /** Replaces the welcome photo between the dates; null keeps it. */
  photoAssetId: string | null;
  /** Hotel-local YYYY-MM-DD, both days included. */
  startDate: string;
  endDate: string;
}

export interface WelcomePromotion {
  id: string;
  enabled: boolean;
  title: Translations;
  body: Translations;
  imageAssetId: string | null;
  /** Hotel-local dates, YYYY-MM-DD; null for open-ended. */
  startDate: string | null;
  endDate: string | null;
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: number[];
  /** Hotel-local HH:mm, e.g. a 17:00–19:00 happy hour. Equal times mean all day. */
  startTime: string;
  endTime: string;
}

export interface WelcomeScreenSettings {
  enabled: boolean;
  showOn: WelcomeShowOn;
  /** Hotel photo behind the welcome screen; null uses the theme wallpaper. */
  photoAssetId: string | null;
  showGuestName: boolean;
  showRoomNumber: boolean;
  wifi: { enabled: boolean; showQr: boolean; security: WifiSecurity };
  clock: { enabled: boolean };
  weather: { enabled: boolean; latitude: number | null; longitude: number | null; locationName: string; unit: TemperatureUnit };
  checkOut: { enabled: boolean };
  breakfast: MealHours;
  lunch: MealHours;
  dinner: MealHours;
  /** Phone defaults to the hotel's phone when empty. The call button asks reception to call the room. */
  reception: { enabled: boolean; phone: string; extension: string; callButton: boolean };
  tiles: WelcomeTile[];
  promotions: WelcomePromotion[];
  intro: { mode: IntroMode; videoAssetId: string | null; musicAssetId: string | null; volumePercent: number; maxSeconds: number };
  languageSwitcher: { enabled: boolean };
  /** Wake-up alarm guests set on the TV (and staff set for a room). */
  alarm: AlarmSettings;
  /** The Streaming card: apps installed on the TV, such as Netflix or YouTube. */
  streaming: StreamingSettings;
  opening: OpeningSettings;
  cast: CastSettings;
  returning: ReturningWelcome;
  seasons: SeasonalWelcome[];
}

/** An Android app by its package name; the label is what guests see (empty uses the TV's own name). */
export interface StreamingApp {
  packageName: string;
  label: string;
}

export interface StreamingSettings {
  enabled: boolean;
  /** Shown first, in this order, on TVs that have them installed. */
  apps: StreamingApp[];
  /** Also show every other app installed on the TV, by name. */
  showOtherApps: boolean;
  /** Never shown, e.g. a service app. */
  hiddenPackages: string[];
}

/** Streaming apps hotels often have on their TVs, offered in the web admin. */
export const KNOWN_STREAMING_APPS: StreamingApp[] = [
  { packageName: 'com.netflix.ninja', label: 'Netflix' },
  { packageName: 'com.google.android.youtube.tv', label: 'YouTube' },
  { packageName: 'antik.sk.tvklan', label: 'Klani Im' },
  { packageName: 'com.morescreens.digitalb', label: 'DigitAlb' },
  { packageName: 'antik.sk.rtshstb', label: 'RTSH Tani' },
  { packageName: 'com.amazon.amazonvideo.livingroom', label: 'Prime Video' },
  { packageName: 'com.disney.disneyplus', label: 'Disney+' },
  { packageName: 'com.spotify.tv.android', label: 'Spotify' },
];


/** Opening hours of a meal; `note` says where, e.g. "Restaurant, ground floor". */
export interface MealHours {
  enabled: boolean;
  startTime: string;
  endTime: string;
  note: Translations;
}

export const MEALS = ['breakfast', 'lunch', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];

export interface AlarmSettings {
  enabled: boolean;
  /** Music file from the media library; null uses the TV's own alarm sound. */
  soundAssetId: string | null;
  /** Loudest volume; the alarm starts quietly and rises to it. */
  volumePercent: number;
  snoozeMinutes: number;
  /** The alarm stops by itself after this long. */
  ringMinutes: number;
}

export const ALARM_LIMITS = { snoozeMinutes: { min: 1, max: 30 }, ringMinutes: { min: 1, max: 30 } } as const;

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export const DEFAULT_WELCOME_TILES: WelcomeTile[] = (['about', 'hotel_info', 'dining', 'spa', 'nearby'] as const).map((kind) => ({
  id: kind,
  kind,
  enabled: true,
  title: {},
  body: {},
  imageAssetId: null,
  items: [],
  links: [],
}));

export const DEFAULT_WELCOME_SETTINGS: WelcomeScreenSettings = {
  enabled: false,
  showOn: 'every_power_on',
  photoAssetId: null,
  showGuestName: true,
  showRoomNumber: false,
  wifi: { enabled: true, showQr: true, security: 'WPA' },
  clock: { enabled: true },
  weather: { enabled: false, latitude: null, longitude: null, locationName: '', unit: 'celsius' },
  checkOut: { enabled: true },
  breakfast: { enabled: false, startTime: '07:00', endTime: '10:30', note: {} },
  lunch: { enabled: false, startTime: '12:30', endTime: '15:00', note: {} },
  dinner: { enabled: false, startTime: '19:00', endTime: '22:30', note: {} },
  reception: { enabled: true, phone: '', extension: '', callButton: true },
  tiles: DEFAULT_WELCOME_TILES,
  promotions: [],
  intro: { mode: 'none', videoAssetId: null, musicAssetId: null, volumePercent: 30, maxSeconds: 60 },
  languageSwitcher: { enabled: true },
  alarm: { enabled: true, soundAssetId: null, volumePercent: 60, snoozeMinutes: 9, ringMinutes: 10 },
  streaming: { enabled: true, apps: KNOWN_STREAMING_APPS.slice(0, 5), showOtherApps: true, hiddenPackages: [] },
  opening: { enabled: false, tagline: {}, seconds: 4 },
  cast: { enabled: false },
  returning: { enabled: false, title: {}, message: {} },
  seasons: [],
};

/** A media file the welcome screen uses, as the web admin shows it. */
export interface WelcomeAssetRef {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
  url: string;
  thumbnailUrl: string | null;
}

export interface WelcomeScreen {
  hotelId: string;
  settings: WelcomeScreenSettings;
  /** The media files the settings name, by id. */
  assets: Record<string, WelcomeAssetRef>;
  updatedBy: string | null;
  updatedAt: string | null;
  /**
   * Secret part of the web welcome page's address (`/tv/<key>`), for Samsung and LG hotel TVs that
   * open a web page at power-on. Null until staff create the link.
   */
  webPageKey: string | null;
}

/** Answer when staff create or renew the web welcome page link. */
export interface WelcomeWebPageLink {
  key: string | null;
}

// ---- Weather ----

export const WEATHER_CONDITIONS = ['clear', 'partly_cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'showers', 'thunderstorm'] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

/** WMO weather interpretation code (as Open-Meteo reports it) to a condition guests read. */
export function weatherCondition(code: number): WeatherCondition {
  if (code <= 1) return 'clear';
  if (code === 2) return 'partly_cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || code === 80 || code === 81 || code === 82) return code >= 80 ? 'showers' : 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'thunderstorm';
  return 'cloudy';
}

export interface WeatherReport {
  /** Rounded, in `unit`. */
  temperature: number;
  high: number | null;
  low: number | null;
  unit: TemperatureUnit;
  condition: WeatherCondition;
  isDay: boolean;
  /** When the provider measured it. */
  observedAt: string;
}

export interface GeocodeResult {
  name: string;
  /** "Tirana, Albania" */
  label: string;
  latitude: number;
  longitude: number;
  timezone: string | null;
}

// ---- What the TV gets ----

export interface DeviceWelcomeTile {
  id: string;
  kind: WelcomeTileKind;
  /** Resolved per language: the hotel's own title, else the kind's built-in name. */
  title: Translations;
  body: Translations;
  imageUrl: string | null;
  items: WelcomeTileItem[];
  /** Shown QR codes only, with a label in each offered language. */
  links: { id: string; label: Translations; url: string }[];
}

export interface DeviceWelcomePromotion extends Omit<WelcomePromotion, 'enabled' | 'imageAssetId'> {
  imageUrl: string | null;
}

export interface DeviceWelcome {
  showOn: WelcomeShowOn;
  /** Path under the server origin; null uses the theme wallpaper. */
  photoUrl: string | null;
  showGuestName: boolean;
  showRoomNumber: boolean;
  /** Null when switched off or the hotel has no guest Wi-Fi. */
  wifi: { ssid: string; password: string; security: WifiSecurity; showQr: boolean; qrPayload: string } | null;
  showClock: boolean;
  /** Null when switched off or no location is set; fetch GET /device/weather for the report. */
  weather: { unit: TemperatureUnit; locationName: string } | null;
  /** Hotel-local HH:mm; null when switched off. */
  checkOutTime: string | null;
  breakfast: DeviceMeal | null;
  lunch: DeviceMeal | null;
  dinner: DeviceMeal | null;
  reception: { phone: string; extension: string; callButton: boolean } | null;
  tiles: DeviceWelcomeTile[];
  /** Promotions that have not ended; the TV shows the ones for today (promotionsForDay). */
  promotions: DeviceWelcomePromotion[];
  intro: { mode: Exclude<IntroMode, 'none'>; url: string; volumePercent: number; maxSeconds: number } | null;
  /** Languages the guest can switch between; the first is the hotel default. */
  languages: string[];
  languageSwitcher: boolean;
  /** Built-in words of the screen in each offered language (see WELCOME_LABELS). */
  labels: Record<string, WelcomeLabels>;
  /** Null when guests cannot set a wake-up alarm. The room's alarm itself is DeviceConfig.wakeUpAlarm. */
  alarm: { soundUrl: string | null; volumePercent: number; snoozeMinutes: number; ringMinutes: number } | null;
  /** Null when the Streaming card is off. */
  streaming: { apps: StreamingApp[]; showOtherApps: boolean; hiddenPackages: string[] } | null;
  /** Null when the opening screen is off. The TV shows the hotel's logo or name over it. */
  opening: { tagline: Translations; seconds: number } | null;
  /** Show the "Cast to this TV" card. */
  cast: boolean;
  /** Null when off. Used when DeviceConfig.guest.returning is true. */
  returning: { title: Translations; message: Translations } | null;
  /** Switched-on seasons that have not ended; the TV shows the one for today. */
  seasons: { id: string; title: Translations; message: Translations; photoUrl: string | null; startDate: string; endDate: string }[];
}

export interface DeviceMeal {
  startTime: string;
  endTime: string;
  note: Translations;
}

// ---- Wake-up alarms ----

/** Who set a room's wake-up alarm: the guest on the TV, or staff in the web admin. */
export type WakeUpAlarmSource = 'guest' | 'staff';

/** A room's wake-up alarm. One per room; every TV in the room rings. */
export interface WakeUpAlarm {
  id: string;
  hotelId: string;
  roomId: string;
  roomNumber: string;
  /** Guest checked in to the room, if any. */
  guestName: string | null;
  /** Hotel-local HH:mm. */
  time: string;
  /** Hotel-local YYYY-MM-DD of the next ring. */
  date: string;
  repeatDaily: boolean;
  setBy: WakeUpAlarmSource;
  setByEmail: string | null;
  lastRangAt: string | null;
  updatedAt: string;
}

export interface WakeUpAlarmInput {
  time: string;
  repeatDaily: boolean;
}

/** The room's alarm as its TVs get it. */
export interface DeviceWakeUpAlarm {
  id: string;
  time: string;
  date: string;
  repeatDaily: boolean;
  /** Changes whenever the alarm is set again, so a TV re-arms it. */
  updatedAt: string;
}

/**
 * Hotel-local date of the next ring of an alarm at `time`: today while that time is still ahead
 * (`now` is the hotel's local date and HH:mm), else tomorrow.
 */
export function nextAlarmDate(time: string, now: { date: string; time: string }): string {
  return time > now.time ? now.date : addDays(now.date, 1);
}

/** Reply to POST /device/reception-call. */
export interface ReceptionCallResult {
  /** `requested`: reception was told now. `pending`: an earlier request is still open. */
  status: 'requested' | 'pending';
}

// ---- Rules shared by the server, the web preview and the TV ----

/**
 * Wi-Fi network as a QR code payload that phone cameras join directly
 * (WIFI:T:WPA;S:name;P:password;;), with \ ; , : " escaped.
 */
export function wifiQrPayload(ssid: string, password: string, security: WifiSecurity): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  const open = security === 'nopass' || !password;
  return `WIFI:T:${open ? 'nopass' : security};S:${esc(ssid)};${open ? '' : `P:${esc(password)};`};`;
}

/**
 * Promotions to show on a given day: on one of its days, inside its dates, and not over yet
 * (a 17:00–19:00 happy hour shows until 19:00). One that runs past midnight still shows that
 * night. The Android launcher has the same rules (WelcomePlan.kt).
 */
export function promotionsForDay<T extends Pick<WelcomePromotion, 'startDate' | 'endDate' | 'daysOfWeek' | 'startTime' | 'endTime'> & { enabled?: boolean }>(
  promotions: T[],
  clock: LocalClock,
): T[] {
  return promotions.filter((p) => {
    if (p.enabled === false) return false;
    if (!p.daysOfWeek.includes(clock.day)) return false;
    if (p.startDate && clock.date < p.startDate) return false;
    if (p.endDate && clock.date > p.endDate) return false;
    const start = minuteOfDay(p.startTime);
    const end = minuteOfDay(p.endTime);
    if (start === end || end < start) return true;
    return clock.minute < end;
  });
}

/** Text in `language`, else the default language, else any language that has it. */
export function translate(t: Translations | undefined, language: string, fallback: string): string {
  if (!t) return '';
  return t[language]?.trim() || t[fallback]?.trim() || Object.values(t).find((v) => v.trim())?.trim() || '';
}

// ---- Built-in words ----

export interface WelcomeLabels extends MenuLabels, CastLabels {
  welcome: string;
  /** Title over a returning guest's name when the hotel wrote none. */
  welcomeBack: string;
  room: string;
  wifi: string;
  network: string;
  password: string;
  scanToConnect: string;
  checkOut: string;
  breakfast: string;
  reception: string;
  dial: string;
  extension: string;
  callReception: string;
  callRequested: string;
  callPending: string;
  todaysOffers: string;
  language: string;
  continue: string;
  hotelGuide: string;
  back: string;
  tile_hotel_info: string;
  tile_dining: string;
  tile_spa: string;
  tile_nearby: string;
  weather_clear: string;
  weather_partly_cloudy: string;
  weather_cloudy: string;
  weather_fog: string;
  weather_drizzle: string;
  weather_rain: string;
  weather_snow: string;
  weather_showers: string;
  weather_thunderstorm: string;
}

export interface MenuLabels {
  tile_about: string;
  lunch: string;
  dinner: string;
  mealTimes: string;
  watchTv: string;
  apps: string;
  messages: string;
  weather: string;
  wakeUp: string;
  noAlarm: string;
  alarmSetFor: string;
  setAlarm: string;
  cancelAlarm: string;
  everyDay: string;
  once: string;
  today: string;
  tomorrow: string;
  goodMorning: string;
  snooze: string;
  stop: string;
  setByReception: string;
  streaming: string;
}

/** Words of the "Cast to this TV" card and screen. */
export interface CastLabels {
  castToTv: string;
  castHeadline: string;
  castStepWifi: string;
  castStepWifiText: string;
  castStepApp: string;
  castStepAppText: string;
  castStepTap: string;
  /** Followed by the TV's name as phones list it. */
  castStepTapText: string;
  scanWithPhone: string;
}

const C = (castToTv: string, castHeadline: string, castStepWifi: string, castStepWifiText: string, castStepApp: string, castStepAppText: string, castStepTap: string, castStepTapText: string, scanWithPhone: string): CastLabels =>
  ({ castToTv, castHeadline, castStepWifi, castStepWifiText, castStepApp, castStepAppText, castStepTap, castStepTapText, scanWithPhone });

const CAST_LABELS: Record<string, CastLabels> = {
  en: C('Cast to this TV', 'Watch your own shows on the big screen', 'Join the hotel Wi-Fi', 'Scan the code with your phone camera.', 'Open your app', 'Netflix, YouTube, your photos and more.', 'Tap the cast button', 'Choose this TV:', 'Scan with your phone camera'),
  ar: C('البث إلى هذا التلفاز', 'شاهد برامجك على الشاشة الكبيرة', 'اتصل بشبكة واي فاي الفندق', 'امسح الرمز بكاميرا هاتفك.', 'افتح تطبيقك', 'Netflix وYouTube وصورك والمزيد.', 'اضغط زر البث', 'اختر هذا التلفاز:', 'امسح بكاميرا هاتفك'),
  it: C('Trasmetti su questa TV', 'Guarda i tuoi programmi sul grande schermo', "Connettiti al Wi-Fi dell'hotel", 'Inquadra il codice con la fotocamera del telefono.', 'Apri la tua app', 'Netflix, YouTube, le tue foto e altro.', 'Tocca il pulsante Trasmetti', 'Scegli questa TV:', 'Inquadra con la fotocamera del telefono'),
  fr: C('Caster sur cette TV', 'Regardez vos programmes sur grand écran', "Connectez-vous au Wi-Fi de l'hôtel", "Scannez le code avec l'appareil photo de votre téléphone.", 'Ouvrez votre application', 'Netflix, YouTube, vos photos et plus encore.', 'Touchez le bouton Caster', 'Choisissez cette TV :', "Scannez avec l'appareil photo de votre téléphone"),
  de: C('Auf diesen Fernseher streamen', 'Ihre eigenen Sendungen auf dem großen Bildschirm', 'Mit dem Hotel-WLAN verbinden', 'Scannen Sie den Code mit der Handykamera.', 'Ihre App öffnen', 'Netflix, YouTube, Ihre Fotos und mehr.', 'Auf das Cast-Symbol tippen', 'Diesen Fernseher wählen:', 'Mit der Handykamera scannen'),
  es: C('Enviar a esta TV', 'Disfruta de tus series en la pantalla grande', 'Conéctate al Wi-Fi del hotel', 'Escanea el código con la cámara del móvil.', 'Abre tu aplicación', 'Netflix, YouTube, tus fotos y más.', 'Toca el botón de enviar', 'Elige esta TV:', 'Escanea con la cámara del móvil'),
  sq: C('Transmeto në këtë TV', 'Shiko emisionet e tua në ekranin e madh', 'Lidhu me Wi-Fi e hotelit', 'Skano kodin me kamerën e telefonit.', 'Hap aplikacionin', 'Netflix, YouTube, fotot e tua dhe më shumë.', 'Shtyp butonin e transmetimit', 'Zgjidh këtë TV:', 'Skano me kamerën e telefonit'),
  tr: C('Bu TV’ye yayınla', 'Kendi programlarınızı büyük ekranda izleyin', 'Otel Wi-Fi ağına bağlanın', 'Kodu telefonunuzun kamerasıyla tarayın.', 'Uygulamanızı açın', 'Netflix, YouTube, fotoğraflarınız ve daha fazlası.', 'Yayınla düğmesine dokunun', 'Bu TV’yi seçin:', 'Telefonunuzun kamerasıyla tarayın'),
  ru: C('Трансляция на этот телевизор', 'Смотрите свои передачи на большом экране', 'Подключитесь к Wi-Fi отеля', 'Отсканируйте код камерой телефона.', 'Откройте приложение', 'Netflix, YouTube, ваши фото и многое другое.', 'Нажмите кнопку трансляции', 'Выберите этот телевизор:', 'Отсканируйте камерой телефона'),
  zh: C('投屏到这台电视', '在大屏幕上观看您自己的节目', '连接酒店 Wi-Fi', '用手机相机扫描二维码。', '打开您的应用', 'Netflix、YouTube、您的照片等。', '点按投屏按钮', '选择这台电视：', '用手机相机扫描'),
  pt: C('Transmitir para esta TV', 'Veja seus programas na tela grande', 'Conecte-se ao Wi-Fi do hotel', 'Leia o código com a câmera do celular.', 'Abra seu aplicativo', 'Netflix, YouTube, suas fotos e mais.', 'Toque no botão de transmitir', 'Escolha esta TV:', 'Leia com a câmera do celular'),
  nl: C('Casten naar deze tv', 'Bekijk uw eigen programma’s op het grote scherm', 'Verbind met de hotelwifi', 'Scan de code met de camera van uw telefoon.', 'Open uw app', 'Netflix, YouTube, uw foto’s en meer.', 'Tik op de castknop', 'Kies deze tv:', 'Scan met de camera van uw telefoon'),
  el: C('Μετάδοση σε αυτή την τηλεόραση', 'Δείτε τις δικές σας εκπομπές στη μεγάλη οθόνη', 'Συνδεθείτε στο Wi-Fi του ξενοδοχείου', 'Σαρώστε τον κωδικό με την κάμερα του κινητού.', 'Ανοίξτε την εφαρμογή σας', 'Netflix, YouTube, οι φωτογραφίες σας και άλλα.', 'Πατήστε το κουμπί μετάδοσης', 'Επιλέξτε αυτή την τηλεόραση:', 'Σαρώστε με την κάμερα του κινητού'),
  ja: C('このテレビにキャスト', 'お好きな番組を大画面で', 'ホテルの Wi-Fi に接続', 'スマートフォンのカメラでコードを読み取ってください。', 'アプリを開く', 'Netflix、YouTube、写真など。', 'キャストボタンをタップ', 'このテレビを選択:', 'スマートフォンのカメラで読み取り'),
  ko: C('이 TV로 전송', '내 프로그램을 큰 화면으로 감상하세요', '호텔 Wi-Fi에 연결', '휴대폰 카메라로 코드를 스캔하세요.', '앱 열기', 'Netflix, YouTube, 사진 등.', '전송 버튼 누르기', '이 TV 선택:', '휴대폰 카메라로 스캔'),
};

/** Words of the guest menu and wake-up alarm, in the same languages. */
const MENU_LABELS: Record<string, MenuLabels> = {
  en: { tile_about: "About the hotel", lunch: "Lunch", dinner: "Dinner", mealTimes: "Restaurant hours", watchTv: "Watch TV", apps: "Apps", messages: "Messages", weather: "Weather", wakeUp: "Wake-up alarm", noAlarm: "No alarm set", alarmSetFor: "Alarm set for", setAlarm: "Set alarm", cancelAlarm: "Turn off alarm", everyDay: "Every day", once: "Once", today: "Today", tomorrow: "Tomorrow", goodMorning: "Good morning", snooze: "Snooze", stop: "Stop", setByReception: "Set by reception", streaming: "Streaming" },
  ar: { tile_about: "عن الفندق", lunch: "الغداء", dinner: "العشاء", mealTimes: "مواعيد المطعم", watchTv: "مشاهدة التلفاز", apps: "التطبيقات", messages: "الرسائل", weather: "الطقس", wakeUp: "منبه الاستيقاظ", noAlarm: "لا يوجد منبه", alarmSetFor: "المنبه مضبوط على", setAlarm: "ضبط المنبه", cancelAlarm: "إيقاف المنبه", everyDay: "كل يوم", once: "مرة واحدة", today: "اليوم", tomorrow: "غداً", goodMorning: "صباح الخير", snooze: "غفوة", stop: "إيقاف", setByReception: "ضبطه الاستقبال", streaming: "البث" },
  it: { tile_about: "L'hotel", lunch: "Pranzo", dinner: "Cena", mealTimes: "Orari del ristorante", watchTv: "Guarda la TV", apps: "App", messages: "Messaggi", weather: "Meteo", wakeUp: "Sveglia", noAlarm: "Nessuna sveglia", alarmSetFor: "Sveglia impostata alle", setAlarm: "Imposta sveglia", cancelAlarm: "Disattiva sveglia", everyDay: "Ogni giorno", once: "Una volta", today: "Oggi", tomorrow: "Domani", goodMorning: "Buongiorno", snooze: "Posticipa", stop: "Ferma", setByReception: "Impostata dalla reception", streaming: "Streaming" },
  fr: { tile_about: "L'hôtel", lunch: "Déjeuner", dinner: "Dîner", mealTimes: "Horaires du restaurant", watchTv: "Regarder la TV", apps: "Applications", messages: "Messages", weather: "Météo", wakeUp: "Réveil", noAlarm: "Aucun réveil", alarmSetFor: "Réveil réglé à", setAlarm: "Régler le réveil", cancelAlarm: "Désactiver le réveil", everyDay: "Tous les jours", once: "Une fois", today: "Aujourd'hui", tomorrow: "Demain", goodMorning: "Bonjour", snooze: "Répéter", stop: "Arrêter", setByReception: "Réglé par la réception", streaming: "Streaming" },
  de: { tile_about: "Über das Hotel", lunch: "Mittagessen", dinner: "Abendessen", mealTimes: "Restaurantzeiten", watchTv: "Fernsehen", apps: "Apps", messages: "Nachrichten", weather: "Wetter", wakeUp: "Weckruf", noAlarm: "Kein Wecker gestellt", alarmSetFor: "Wecker gestellt auf", setAlarm: "Wecker stellen", cancelAlarm: "Wecker ausschalten", everyDay: "Jeden Tag", once: "Einmal", today: "Heute", tomorrow: "Morgen", goodMorning: "Guten Morgen", snooze: "Schlummern", stop: "Aus", setByReception: "Von der Rezeption gestellt", streaming: "Streaming" },
  es: { tile_about: "Sobre el hotel", lunch: "Almuerzo", dinner: "Cena", mealTimes: "Horario del restaurante", watchTv: "Ver TV", apps: "Aplicaciones", messages: "Mensajes", weather: "Tiempo", wakeUp: "Despertador", noAlarm: "Sin alarma", alarmSetFor: "Alarma a las", setAlarm: "Poner alarma", cancelAlarm: "Apagar alarma", everyDay: "Todos los días", once: "Una vez", today: "Hoy", tomorrow: "Mañana", goodMorning: "Buenos días", snooze: "Posponer", stop: "Detener", setByReception: "Puesta por recepción", streaming: "Streaming" },
  sq: { tile_about: "Rreth hotelit", lunch: "Dreka", dinner: "Darka", mealTimes: "Oraret e restorantit", watchTv: "Shiko TV", apps: "Aplikacionet", messages: "Mesazhet", weather: "Moti", wakeUp: "Alarmi i zgjimit", noAlarm: "Asnjë alarm", alarmSetFor: "Alarmi në", setAlarm: "Vendos alarmin", cancelAlarm: "Fik alarmin", everyDay: "Çdo ditë", once: "Një herë", today: "Sot", tomorrow: "Nesër", goodMorning: "Mirëmëngjes", snooze: "Shtyje", stop: "Ndalo", setByReception: "Vendosur nga recepsioni", streaming: "Streaming" },
  tr: { tile_about: "Otel hakkında", lunch: "Öğle yemeği", dinner: "Akşam yemeği", mealTimes: "Restoran saatleri", watchTv: "TV izle", apps: "Uygulamalar", messages: "Mesajlar", weather: "Hava durumu", wakeUp: "Uyandırma alarmı", noAlarm: "Alarm kurulmadı", alarmSetFor: "Alarm saati", setAlarm: "Alarm kur", cancelAlarm: "Alarmı kapat", everyDay: "Her gün", once: "Bir kez", today: "Bugün", tomorrow: "Yarın", goodMorning: "Günaydın", snooze: "Ertele", stop: "Durdur", setByReception: "Resepsiyon tarafından kuruldu", streaming: "Dijital yayın" },
  ru: { tile_about: "Об отеле", lunch: "Обед", dinner: "Ужин", mealTimes: "Часы работы ресторана", watchTv: "Смотреть ТВ", apps: "Приложения", messages: "Сообщения", weather: "Погода", wakeUp: "Будильник", noAlarm: "Будильник не установлен", alarmSetFor: "Будильник на", setAlarm: "Установить будильник", cancelAlarm: "Выключить будильник", everyDay: "Каждый день", once: "Один раз", today: "Сегодня", tomorrow: "Завтра", goodMorning: "Доброе утро", snooze: "Отложить", stop: "Стоп", setByReception: "Установлен ресепшн", streaming: "Стриминг" },
  zh: { tile_about: "关于酒店", lunch: "午餐", dinner: "晚餐", mealTimes: "餐厅营业时间", watchTv: "看电视", apps: "应用", messages: "消息", weather: "天气", wakeUp: "叫醒闹钟", noAlarm: "未设闹钟", alarmSetFor: "闹钟时间", setAlarm: "设置闹钟", cancelAlarm: "关闭闹钟", everyDay: "每天", once: "一次", today: "今天", tomorrow: "明天", goodMorning: "早上好", snooze: "稍后提醒", stop: "停止", setByReception: "由前台设置", streaming: "流媒体" },
  pt: { tile_about: "Sobre o hotel", lunch: "Almoço", dinner: "Jantar", mealTimes: "Horário do restaurante", watchTv: "Ver TV", apps: "Aplicativos", messages: "Mensagens", weather: "Tempo", wakeUp: "Despertador", noAlarm: "Nenhum alarme", alarmSetFor: "Alarme às", setAlarm: "Definir alarme", cancelAlarm: "Desligar alarme", everyDay: "Todos os dias", once: "Uma vez", today: "Hoje", tomorrow: "Amanhã", goodMorning: "Bom dia", snooze: "Soneca", stop: "Parar", setByReception: "Definido pela recepção", streaming: "Streaming" },
  nl: { tile_about: "Over het hotel", lunch: "Lunch", dinner: "Diner", mealTimes: "Openingstijden restaurant", watchTv: "Tv kijken", apps: "Apps", messages: "Berichten", weather: "Weer", wakeUp: "Wekker", noAlarm: "Geen wekker", alarmSetFor: "Wekker om", setAlarm: "Wekker zetten", cancelAlarm: "Wekker uitzetten", everyDay: "Elke dag", once: "Eenmalig", today: "Vandaag", tomorrow: "Morgen", goodMorning: "Goedemorgen", snooze: "Sluimeren", stop: "Stop", setByReception: "Gezet door de receptie", streaming: "Streaming" },
  el: { tile_about: "Το ξενοδοχείο", lunch: "Μεσημεριανό", dinner: "Δείπνο", mealTimes: "Ώρες εστιατορίου", watchTv: "Τηλεόραση", apps: "Εφαρμογές", messages: "Μηνύματα", weather: "Καιρός", wakeUp: "Ξυπνητήρι", noAlarm: "Χωρίς ξυπνητήρι", alarmSetFor: "Ξυπνητήρι στις", setAlarm: "Ορισμός ξυπνητηριού", cancelAlarm: "Απενεργοποίηση", everyDay: "Κάθε μέρα", once: "Μία φορά", today: "Σήμερα", tomorrow: "Αύριο", goodMorning: "Καλημέρα", snooze: "Αναβολή", stop: "Διακοπή", setByReception: "Από τη ρεσεψιόν", streaming: "Streaming" },
  ja: { tile_about: "ホテルについて", lunch: "昼食", dinner: "夕食", mealTimes: "レストラン営業時間", watchTv: "テレビを見る", apps: "アプリ", messages: "メッセージ", weather: "天気", wakeUp: "目覚まし", noAlarm: "アラームなし", alarmSetFor: "アラーム", setAlarm: "アラームを設定", cancelAlarm: "アラームをオフ", everyDay: "毎日", once: "1回のみ", today: "今日", tomorrow: "明日", goodMorning: "おはようございます", snooze: "スヌーズ", stop: "停止", setByReception: "フロントが設定", streaming: "ストリーミング" },
  ko: { tile_about: "호텔 소개", lunch: "점심", dinner: "저녁", mealTimes: "레스토랑 운영 시간", watchTv: "TV 보기", apps: "앱", messages: "메시지", weather: "날씨", wakeUp: "모닝콜 알람", noAlarm: "알람 없음", alarmSetFor: "알람 시각", setAlarm: "알람 설정", cancelAlarm: "알람 끄기", everyDay: "매일", once: "한 번", today: "오늘", tomorrow: "내일", goodMorning: "좋은 아침입니다", snooze: "다시 알림", stop: "정지", setByReception: "프런트에서 설정", streaming: "스트리밍" },
};

/** "Welcome back", for returning guests. */
const WELCOME_BACK: Record<string, string> = {
  en: 'Welcome back', ar: 'أهلاً بعودتكم', it: 'Bentornati', fr: 'Bon retour parmi nous', de: 'Willkommen zurück', es: 'Bienvenido de nuevo',
  sq: 'Mirë se u kthyet', tr: 'Tekrar hoş geldiniz', ru: 'С возвращением', zh: '欢迎再次光临', pt: 'Bem-vindo de volta', nl: 'Welkom terug',
  el: 'Καλώς ήρθατε ξανά', ja: 'おかえりなさいませ', ko: '다시 오신 것을 환영합니다',
};

const L = (
  welcome: string, room: string, wifi: string, network: string, password: string, scanToConnect: string, checkOut: string, breakfast: string,
  reception: string, dial: string, extension: string, callReception: string, callRequested: string, callPending: string, todaysOffers: string,
  language: string, cont: string, hotelGuide: string, back: string, info: string, dining: string, spa: string, nearby: string,
  weather: [string, string, string, string, string, string, string, string, string],
): WelcomeLabels => ({
  welcome, room, wifi, network, password, scanToConnect, checkOut, breakfast, reception, dial, extension, callReception, callRequested, callPending,
  todaysOffers, language, continue: cont, hotelGuide, back, tile_hotel_info: info, tile_dining: dining, tile_spa: spa, tile_nearby: nearby,
  weather_clear: weather[0], weather_partly_cloudy: weather[1], weather_cloudy: weather[2], weather_fog: weather[3], weather_drizzle: weather[4],
  weather_rain: weather[5], weather_snow: weather[6], weather_showers: weather[7], weather_thunderstorm: weather[8],
  ...MENU_LABELS.en!,
  ...CAST_LABELS.en!,
  welcomeBack: WELCOME_BACK.en!,
});

const WELCOME_BASE: Record<string, WelcomeLabels> = {
  en: L('Welcome', 'Room', 'Wi-Fi', 'Network', 'Password', 'Scan to connect', 'Check-out', 'Breakfast', 'Reception', 'Dial', 'ext.', 'Call reception', 'Reception will call you shortly', 'Reception already has your request', "Today's offers", 'Language', 'Continue', 'Hotel guide', 'Back', 'Hotel info', 'Restaurant & room service', 'Spa', 'Things to do nearby',
    ['Clear', 'Partly cloudy', 'Cloudy', 'Fog', 'Drizzle', 'Rain', 'Snow', 'Showers', 'Thunderstorm']),
  ar: L('أهلاً بكم', 'الغرفة', 'واي فاي', 'الشبكة', 'كلمة المرور', 'امسح للاتصال', 'المغادرة', 'الإفطار', 'الاستقبال', 'اتصل', 'تحويلة', 'اتصل بالاستقبال', 'سيتصل بك الاستقبال قريباً', 'طلبك لدى الاستقبال بالفعل', 'عروض اليوم', 'اللغة', 'متابعة', 'دليل الفندق', 'رجوع', 'معلومات الفندق', 'المطعم وخدمة الغرف', 'سبا', 'أماكن قريبة',
    ['صافٍ', 'غائم جزئياً', 'غائم', 'ضباب', 'رذاذ', 'مطر', 'ثلج', 'زخات', 'عاصفة رعدية']),
  it: L('Benvenuti', 'Camera', 'Wi-Fi', 'Rete', 'Password', 'Inquadra per connetterti', 'Check-out', 'Colazione', 'Reception', 'Chiama', 'int.', 'Chiama la reception', 'La reception ti chiamerà a breve', 'La reception ha già la tua richiesta', 'Offerte di oggi', 'Lingua', 'Continua', 'Guida dell’hotel', 'Indietro', 'Info hotel', 'Ristorante e servizio in camera', 'Spa', 'Cosa fare nei dintorni',
    ['Sereno', 'Parzialmente nuvoloso', 'Nuvoloso', 'Nebbia', 'Pioviggine', 'Pioggia', 'Neve', 'Rovesci', 'Temporale']),
  fr: L('Bienvenue', 'Chambre', 'Wi-Fi', 'Réseau', 'Mot de passe', 'Scannez pour vous connecter', 'Départ', 'Petit-déjeuner', 'Réception', 'Composez le', 'poste', 'Appeler la réception', 'La réception va vous rappeler', 'La réception a déjà votre demande', 'Offres du jour', 'Langue', 'Continuer', 'Guide de l’hôtel', 'Retour', 'Infos hôtel', 'Restaurant et room service', 'Spa', 'À faire à proximité',
    ['Dégagé', 'Partiellement nuageux', 'Nuageux', 'Brouillard', 'Bruine', 'Pluie', 'Neige', 'Averses', 'Orage']),
  de: L('Willkommen', 'Zimmer', 'WLAN', 'Netzwerk', 'Passwort', 'Zum Verbinden scannen', 'Check-out', 'Frühstück', 'Rezeption', 'Wählen Sie', 'Durchwahl', 'Rezeption anrufen', 'Die Rezeption ruft Sie gleich an', 'Die Rezeption hat Ihre Anfrage bereits', 'Angebote heute', 'Sprache', 'Weiter', 'Hotelführer', 'Zurück', 'Hotelinfo', 'Restaurant & Zimmerservice', 'Spa', 'Ausflugstipps',
    ['Klar', 'Teilweise bewölkt', 'Bewölkt', 'Nebel', 'Nieselregen', 'Regen', 'Schnee', 'Schauer', 'Gewitter']),
  es: L('Bienvenido', 'Habitación', 'Wi-Fi', 'Red', 'Contraseña', 'Escanea para conectarte', 'Salida', 'Desayuno', 'Recepción', 'Marque', 'ext.', 'Llamar a recepción', 'Recepción le llamará en breve', 'Recepción ya tiene su solicitud', 'Ofertas de hoy', 'Idioma', 'Continuar', 'Guía del hotel', 'Atrás', 'Información del hotel', 'Restaurante y servicio de habitaciones', 'Spa', 'Qué hacer cerca',
    ['Despejado', 'Parcialmente nublado', 'Nublado', 'Niebla', 'Llovizna', 'Lluvia', 'Nieve', 'Chubascos', 'Tormenta']),
  sq: L('Mirë se vini', 'Dhoma', 'Wi-Fi', 'Rrjeti', 'Fjalëkalimi', 'Skano për t’u lidhur', 'Largimi', 'Mëngjesi', 'Recepsioni', 'Telefononi', 'linja', 'Telefono recepsionin', 'Recepsioni do t’ju telefonojë së shpejti', 'Recepsioni e ka marrë kërkesën tuaj', 'Ofertat e sotme', 'Gjuha', 'Vazhdo', 'Udhëzuesi i hotelit', 'Mbrapa', 'Info për hotelin', 'Restoranti dhe shërbimi në dhomë', 'Spa', 'Çfarë të bëni afër',
    ['Kthjellët', 'Pjesërisht me re', 'Me re', 'Mjegull', 'Shi i imët', 'Shi', 'Borë', 'Rrebeshe', 'Stuhi']),
  tr: L('Hoş geldiniz', 'Oda', 'Wi-Fi', 'Ağ', 'Şifre', 'Bağlanmak için tarayın', 'Çıkış', 'Kahvaltı', 'Resepsiyon', 'Arayın', 'dahili', 'Resepsiyonu ara', 'Resepsiyon sizi birazdan arayacak', 'Resepsiyon talebinizi zaten aldı', 'Bugünün fırsatları', 'Dil', 'Devam', 'Otel rehberi', 'Geri', 'Otel bilgileri', 'Restoran ve oda servisi', 'Spa', 'Yakındaki yerler',
    ['Açık', 'Parçalı bulutlu', 'Bulutlu', 'Sis', 'Çisenti', 'Yağmur', 'Kar', 'Sağanak', 'Fırtına']),
  ru: L('Добро пожаловать', 'Номер', 'Wi-Fi', 'Сеть', 'Пароль', 'Отсканируйте для подключения', 'Выезд', 'Завтрак', 'Ресепшн', 'Наберите', 'доб.', 'Позвонить на ресепшн', 'Ресепшн скоро вам перезвонит', 'Ресепшн уже получил ваш запрос', 'Предложения дня', 'Язык', 'Продолжить', 'Гид по отелю', 'Назад', 'Об отеле', 'Ресторан и обслуживание номеров', 'Спа', 'Что посмотреть рядом',
    ['Ясно', 'Переменная облачность', 'Облачно', 'Туман', 'Морось', 'Дождь', 'Снег', 'Ливни', 'Гроза']),
  zh: L('欢迎', '房间', 'Wi-Fi', '网络', '密码', '扫码连接', '退房', '早餐', '前台', '拨打', '分机', '呼叫前台', '前台将很快给您回电', '前台已收到您的请求', '今日优惠', '语言', '继续', '酒店指南', '返回', '酒店信息', '餐厅与客房送餐', '水疗', '周边玩乐',
    ['晴', '多云', '阴', '雾', '毛毛雨', '雨', '雪', '阵雨', '雷暴']),
  pt: L('Bem-vindo', 'Quarto', 'Wi-Fi', 'Rede', 'Senha', 'Leia para se conectar', 'Check-out', 'Café da manhã', 'Recepção', 'Disque', 'ramal', 'Ligar para a recepção', 'A recepção ligará para você em breve', 'A recepção já recebeu seu pedido', 'Ofertas de hoje', 'Idioma', 'Continuar', 'Guia do hotel', 'Voltar', 'Informações do hotel', 'Restaurante e serviço de quarto', 'Spa', 'O que fazer por perto',
    ['Céu limpo', 'Parcialmente nublado', 'Nublado', 'Nevoeiro', 'Garoa', 'Chuva', 'Neve', 'Pancadas de chuva', 'Trovoada']),
  nl: L('Welkom', 'Kamer', 'Wifi', 'Netwerk', 'Wachtwoord', 'Scan om te verbinden', 'Uitchecken', 'Ontbijt', 'Receptie', 'Bel', 'toestel', 'Receptie bellen', 'De receptie belt u zo terug', 'De receptie heeft uw verzoek al', 'Aanbiedingen van vandaag', 'Taal', 'Verder', 'Hotelgids', 'Terug', 'Hotelinformatie', 'Restaurant en roomservice', 'Spa', 'In de buurt',
    ['Helder', 'Half bewolkt', 'Bewolkt', 'Mist', 'Motregen', 'Regen', 'Sneeuw', 'Buien', 'Onweer']),
  el: L('Καλώς ήρθατε', 'Δωμάτιο', 'Wi-Fi', 'Δίκτυο', 'Κωδικός', 'Σαρώστε για σύνδεση', 'Αναχώρηση', 'Πρωινό', 'Ρεσεψιόν', 'Καλέστε', 'εσωτ.', 'Κλήση ρεσεψιόν', 'Η ρεσεψιόν θα σας καλέσει σύντομα', 'Η ρεσεψιόν έχει ήδη το αίτημά σας', 'Προσφορές ημέρας', 'Γλώσσα', 'Συνέχεια', 'Οδηγός ξενοδοχείου', 'Πίσω', 'Πληροφορίες ξενοδοχείου', 'Εστιατόριο και room service', 'Σπα', 'Τι να κάνετε κοντά',
    ['Αίθριος', 'Λίγα σύννεφα', 'Συννεφιά', 'Ομίχλη', 'Ψιχάλα', 'Βροχή', 'Χιόνι', 'Μπόρες', 'Καταιγίδα']),
  ja: L('ようこそ', '客室', 'Wi-Fi', 'ネットワーク', 'パスワード', 'スキャンして接続', 'チェックアウト', '朝食', 'フロント', 'ダイヤル', '内線', 'フロントに電話', 'まもなくフロントからお電話します', 'フロントはすでにご依頼を承っています', '本日のおすすめ', '言語', '続ける', 'ホテルガイド', '戻る', 'ホテル情報', 'レストラン・ルームサービス', 'スパ', '周辺の観光',
    ['晴れ', '晴れ時々曇り', '曇り', '霧', '霧雨', '雨', '雪', 'にわか雨', '雷雨']),
  ko: L('환영합니다', '객실', 'Wi-Fi', '네트워크', '비밀번호', '스캔하여 연결', '체크아웃', '조식', '프런트', '다이얼', '내선', '프런트에 전화', '프런트에서 곧 연락드립니다', '프런트에서 이미 요청을 받았습니다', '오늘의 혜택', '언어', '계속', '호텔 안내', '뒤로', '호텔 정보', '레스토랑 및 룸서비스', '스파', '주변 즐길 거리',
    ['맑음', '구름 조금', '흐림', '안개', '이슬비', '비', '눈', '소나기', '뇌우']),
};

/** The screen's own words in every guest language the platform offers (GUEST_LANGUAGES). */
export const WELCOME_LABELS: Record<string, WelcomeLabels> = Object.fromEntries(
  Object.entries(WELCOME_BASE).map(([l, base]) => [l, { ...base, ...(MENU_LABELS[l] ?? MENU_LABELS.en!), ...(CAST_LABELS[l] ?? CAST_LABELS.en!), welcomeBack: WELCOME_BACK[l] ?? WELCOME_BACK.en! }]),
);

/** Built-in words in a language ("de" or "de-AT"), falling back to English. */
export const welcomeLabels = (language: string): WelcomeLabels => WELCOME_LABELS[language.split('-')[0]!] ?? WELCOME_LABELS.en!;

/** A tile's title in a language: the hotel's own, else the built-in name of its kind. */
export function tileTitle(tile: Pick<WelcomeTile, 'kind' | 'title'>, language: string, fallback: string): string {
  const own = translate(tile.title, language, fallback);
  if (own || tile.kind === 'custom') return own;
  return welcomeLabels(language)[`tile_${tile.kind}`];
}
