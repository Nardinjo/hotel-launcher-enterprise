/**
 * Welcome screen: the branded screen a hotel TV shows at power-on, set up per hotel in the web
 * admin. It builds on the hotel's guest settings (welcome message, Wi-Fi, check-out time, phone,
 * languages, logo and theme) and adds the photo, weather, tiles, promotions and power-on media.
 */
import type { LocalClock } from './media.js';
import { minuteOfDay } from './media.js';

/** Text in each guest language, keyed by language code ("en", "de"). */
export type Translations = Record<string, string>;

export const WELCOME_SHOW_ON = ['every_power_on', 'new_guest'] as const;
/**
 * `every_power_on`: whenever the TV is switched on (and after a restart).
 * `new_guest`: once per stay, the first time the TV is switched on after check-in.
 */
export type WelcomeShowOn = (typeof WELCOME_SHOW_ON)[number];

export const WIFI_SECURITY = ['WPA', 'WEP', 'nopass'] as const;
export type WifiSecurity = (typeof WIFI_SECURITY)[number];

export const TEMPERATURE_UNITS = ['celsius', 'fahrenheit'] as const;
export type TemperatureUnit = (typeof TEMPERATURE_UNITS)[number];

export const WELCOME_TILE_KINDS = ['hotel_info', 'dining', 'spa', 'nearby', 'custom'] as const;
export type WelcomeTileKind = (typeof WELCOME_TILE_KINDS)[number];

export const INTRO_MODES = ['none', 'video', 'music'] as const;
/** What plays at power-on: nothing, a short video before the welcome screen, or music under it. */
export type IntroMode = (typeof INTRO_MODES)[number];

export const WELCOME_LIMITS = {
  tiles: 8,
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
  breakfast: { enabled: boolean; startTime: string; endTime: string; note: Translations };
  /** Phone defaults to the hotel's phone when empty. The call button asks reception to call the room. */
  reception: { enabled: boolean; phone: string; extension: string; callButton: boolean };
  tiles: WelcomeTile[];
  promotions: WelcomePromotion[];
  intro: { mode: IntroMode; videoAssetId: string | null; musicAssetId: string | null; volumePercent: number; maxSeconds: number };
  languageSwitcher: { enabled: boolean };
}

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export const DEFAULT_WELCOME_TILES: WelcomeTile[] = (['hotel_info', 'dining', 'spa', 'nearby'] as const).map((kind) => ({
  id: kind,
  kind,
  enabled: true,
  title: {},
  body: {},
  imageAssetId: null,
  items: [],
}));

export const DEFAULT_WELCOME_SETTINGS: WelcomeScreenSettings = {
  enabled: false,
  showOn: 'every_power_on',
  photoAssetId: null,
  showGuestName: true,
  showRoomNumber: true,
  wifi: { enabled: true, showQr: true, security: 'WPA' },
  clock: { enabled: true },
  weather: { enabled: false, latitude: null, longitude: null, locationName: '', unit: 'celsius' },
  checkOut: { enabled: true },
  breakfast: { enabled: false, startTime: '07:00', endTime: '10:30', note: {} },
  reception: { enabled: true, phone: '', extension: '', callButton: true },
  tiles: DEFAULT_WELCOME_TILES,
  promotions: [],
  intro: { mode: 'none', videoAssetId: null, musicAssetId: null, volumePercent: 30, maxSeconds: 60 },
  languageSwitcher: { enabled: true },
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
  breakfast: { startTime: string; endTime: string; note: Translations } | null;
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

export interface WelcomeLabels {
  welcome: string;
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
});

/** The screen's own words in every guest language the platform offers (GUEST_LANGUAGES). */
export const WELCOME_LABELS: Record<string, WelcomeLabels> = {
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

/** Built-in words in a language ("de" or "de-AT"), falling back to English. */
export const welcomeLabels = (language: string): WelcomeLabels => WELCOME_LABELS[language.split('-')[0]!] ?? WELCOME_LABELS.en!;

/** A tile's title in a language: the hotel's own, else the built-in name of its kind. */
export function tileTitle(tile: Pick<WelcomeTile, 'kind' | 'title'>, language: string, fallback: string): string {
  const own = translate(tile.title, language, fallback);
  if (own || tile.kind === 'custom') return own;
  return welcomeLabels(language)[`tile_${tile.kind}`];
}
