import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { translate, welcomeLabels, type DeviceWelcome, type WeatherReport, type WelcomeLabels, type WelcomeWebPageLink } from '@hle/shared';
import { hotelLogoUrl, type HotelRow } from '../models/fleet.model.js';
import { HotelRepository } from '../repositories/hotel.repository.js';
import { RoomRepository } from '../repositories/room.repository.js';
import { StayRepository } from '../repositories/stay.repository.js';
import { ThemeRepository } from '../repositories/theme.repository.js';
import { Errors } from '../utils/errors.js';
import { zonedInstant } from '../utils/local-clock.js';
import { localDate, parseJson } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { assertHotelAccess } from './hotel-scope.js';
import { resolveBranding } from './theme.service.js';
import type { Actor } from './user.service.js';
import { welcomeService } from './welcome.service.js';

/**
 * The web welcome page: the hotel's power-on welcome screen as a plain web page, for Samsung and LG
 * hotel TVs that cannot run the Android launcher but can open a web page when they turn on.
 * Its address is `/tv/<key>`, with `?room=101` for a room's guest name. The page is view-only and
 * reloads itself, so dashboard changes reach the TVs within minutes.
 */

/** How often the page reloads itself (only when the server answers, so an outage keeps the last page). */
export const WEB_PAGE_RELOAD_MS = 5 * 60_000;
export const WEB_PAGE_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

const RTL = new Set(['ar', 'he', 'fa', 'ur']);

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The CSS url() of a same-origin path; paths from the server never hold quotes, but keep them out anyway. */
const cssUrl = (path: string) => `url("${path.replace(/["\\\n\r]/g, '')}")`;

export interface WebPageInput {
  hotel: Pick<HotelRow, 'name' | 'timezone' | 'default_language'> & { welcomeMessages: Record<string, string>; logoUrl: string | null };
  /** Null while the hotel's welcome screen is switched off: the page then shows the name, message and clock only. */
  welcome: DeviceWelcome | null;
  wallpaperUrl: string | null;
  room: { number: string } | null;
  guest: { name: string; language: string | null } | null;
  weather: WeatherReport | null;
  /** Language asked for in the address (?lang=). */
  language: string | null;
  wifiQrSvg: string | null;
  now: Date;
  nonce: string;
}

/** Hotel wall clock as if it were UTC, so the page can count on from it with getUTCHours(). */
function hotelClockMs(timeZone: string, now: Date): number {
  const date = localDate(timeZone, now);
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  const offset = Date.parse(`${date}T${hm}:00Z`) - zonedInstant(timeZone, date, hm);
  return now.getTime() + offset;
}

function pickLanguage(input: WebPageInput, languages: string[]): string {
  const wanted = [input.language, input.guest?.language, input.hotel.default_language];
  return wanted.find((l): l is string => Boolean(l && languages.includes(l))) ?? input.hotel.default_language;
}

/** The whole page as HTML. Plain ES5 and simple CSS, so older TV browsers show it too. */
export function renderWebPage(input: WebPageInput): string {
  const w = input.welcome;
  const languages = w?.languages.length ? w.languages : [input.hotel.default_language];
  const lang = pickLanguage(input, languages);
  const fallback = input.hotel.default_language;
  const L: WelcomeLabels = w?.labels[lang] ?? welcomeLabels(lang);
  const today = localDate(input.hotel.timezone, input.now);
  const season = w?.seasons.find((s) => s.startDate <= today && s.endDate >= today) ?? null;

  const name = w?.showGuestName && input.guest ? input.guest.name.trim() : '';
  const title = (season && translate(season.title, lang, fallback)) || L.welcome;
  const message = (season && translate(season.message, lang, fallback)) || translate(input.hotel.welcomeMessages, lang, fallback);
  const photo = season?.photoUrl ?? w?.photoUrl ?? input.wallpaperUrl;
  const dateText = new Intl.DateTimeFormat(lang, { timeZone: input.hotel.timezone, weekday: 'long', day: 'numeric', month: 'long' }).format(input.now);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: input.hotel.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(input.now);
  const e = escapeHtml;

  const cards: string[] = [];
  if (w?.wifi) {
    cards.push(
      `<div class="card wifi">${input.wifiQrSvg ? `<div class="qr">${input.wifiQrSvg}</div>` : ''}<div class="txt"><div class="k">${e(L.wifi)}</div>` +
        `<div class="v">${e(w.wifi.ssid)}</div>${w.wifi.password ? `<div class="s">${e(L.password)}: ${e(w.wifi.password)}</div>` : ''}` +
        `${input.wifiQrSvg ? `<div class="s">${e(L.scanToConnect)}</div>` : ''}</div></div>`,
    );
  }
  const meals = (
    [
      [L.breakfast, w?.breakfast],
      [L.lunch, w?.lunch],
      [L.dinner, w?.dinner],
    ] as const
  ).filter(([, m]) => m);
  if (meals.length) {
    cards.push(
      `<div class="card"><div class="k">${e(L.mealTimes)}</div>${meals.map(([label, m]) => `<div class="s"><span class="m">${e(label)}</span> ${e(m!.startTime)} – ${e(m!.endTime)}</div>`).join('')}</div>`,
    );
  }
  if (w?.checkOutTime) cards.push(`<div class="card"><div class="k">${e(L.checkOut)}</div><div class="v">${e(w.checkOutTime)}</div></div>`);
  if (w?.reception?.phone) {
    cards.push(
      `<div class="card"><div class="k">${e(L.reception)}</div><div class="v">${e(w.reception.phone)}</div>${w.reception.extension ? `<div class="s">${e(L.extension)} ${e(w.reception.extension)}</div>` : ''}</div>`,
    );
  }

  const weather =
    w?.weather && input.weather
      ? `<div class="weather">${e(String(input.weather.temperature))}°${input.weather.unit === 'fahrenheit' ? 'F' : 'C'} · ${e(L[`weather_${input.weather.condition}`])}${w.weather.locationName ? ` · ${e(w.weather.locationName)}` : ''}</div>`
      : '';
  const logo = input.hotel.logoUrl ? `<img class="logo" src="${e(input.hotel.logoUrl)}" alt="${e(input.hotel.name)}">` : `<div class="brand">${e(input.hotel.name)}</div>`;
  const roomLine = w?.showRoomNumber && input.room ? `<div class="room">${e(L.room)} ${e(input.room.number)}</div>` : '';
  // Champagne gold, as on the Android welcome screen.
  const accent = '#D4B67A';

  return `<!DOCTYPE html>
<html lang="${e(lang)}" dir="${RTL.has(lang.split('-')[0]!) ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${e(input.hotel.name)}</title>
<style nonce="${input.nonce}">
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0d0b09;color:#f4efe6;font-family:"Jost","Helvetica Neue",Arial,sans-serif;cursor:none}
.bg,.photo,.shade,.shade2{position:absolute;top:0;left:0;right:0;bottom:0}
.bg{background:#1a1612 center/cover no-repeat;-webkit-filter:blur(40px) brightness(.55);filter:blur(40px) brightness(.55);-webkit-transform:scale(1.15);transform:scale(1.15)}
.photo{background:center/contain no-repeat}
.shade2{bottom:auto;height:34vh;background:-webkit-linear-gradient(top,rgba(8,6,4,.7),rgba(8,6,4,0));background:linear-gradient(to bottom,rgba(8,6,4,.7),rgba(8,6,4,0))}
.shade{background:-webkit-linear-gradient(bottom,rgba(8,6,4,.92) 0%,rgba(8,6,4,.55) 40%,rgba(8,6,4,0) 70%);background:linear-gradient(to top,rgba(8,6,4,.92) 0%,rgba(8,6,4,.55) 40%,rgba(8,6,4,0) 70%)}
.top{position:absolute;top:5vh;left:5vw;right:5vw;text-shadow:0 2px 12px rgba(0,0,0,.6)}
.logo{max-height:10vh;max-width:30vw}
.brand{font-family:"Cormorant Garamond",Georgia,serif;font-size:4.2vh;letter-spacing:.3em;text-transform:uppercase;color:${accent}}
.time{position:absolute;top:0;right:0;text-align:right;text-shadow:0 2px 12px rgba(0,0,0,.6)}
[dir=rtl] .time{right:auto;left:0;text-align:left}
.clock{font-size:9vh;font-weight:300;line-height:1}
.date{font-size:2.6vh;margin-top:1vh;opacity:.9}
.weather{font-size:2.6vh;margin-top:.8vh;color:${accent}}
.main{position:absolute;left:5vw;right:5vw;bottom:${cards.length ? '27vh' : '9vh'}}
.room{font-size:2.4vh;letter-spacing:.25em;text-transform:uppercase;color:${accent};margin-bottom:1.5vh}
h1{font-family:"Cormorant Garamond",Georgia,serif;font-weight:500;font-size:9vh;line-height:1.05;margin:0;text-shadow:0 2px 16px rgba(0,0,0,.5)}
h1 .name{color:${accent}}
.msg{font-size:3vh;font-weight:300;max-width:62vw;margin-top:2vh;line-height:1.4;opacity:.92}
.cards{position:absolute;left:5vw;right:5vw;bottom:6vh;white-space:nowrap}
.card{display:inline-block;vertical-align:top;-webkit-box-sizing:border-box;box-sizing:border-box;min-height:17vh;white-space:normal;margin-right:1.6vw;padding:2.2vh 1.6vw;background:rgba(20,16,12,.62);border:1px solid rgba(212,182,122,.35);border-radius:1.2vh}
[dir=rtl] .card{margin-right:0;margin-left:1.6vw}
.card .k{font-size:1.9vh;letter-spacing:.2em;text-transform:uppercase;color:${accent};margin-bottom:1vh}
.card .v{font-size:3.4vh}
.card .s{font-size:2.2vh;opacity:.88;margin-top:.5vh}
.card .m{display:inline-block;min-width:9vw;opacity:.75}
.wifi .qr{display:inline-block;vertical-align:middle;width:12vh;height:12vh;background:#fff;padding:.6vh;border-radius:.6vh;margin-right:1.2vw}
.wifi .qr svg{width:100%;height:100%;display:block}
.wifi .txt{display:inline-block;vertical-align:middle}
</style>
</head>
<body>
${photo ? `<div class="bg" style="background-image:${e(cssUrl(photo))}"></div><div class="photo" style="background-image:${e(cssUrl(photo))}"></div>` : '<div class="bg"></div>'}
<div class="shade"></div><div class="shade2"></div>
<div class="top">${logo}<div class="time"><div class="clock" id="clock">${e(clock)}</div><div class="date">${e(dateText)}</div>${weather}</div></div>
<div class="main">${roomLine}<h1>${e(title)}${name ? `,<br><span class="name">${e(name)}</span>` : ''}</h1>${message ? `<div class="msg">${e(message)}</div>` : ''}</div>
${cards.length ? `<div class="cards">${cards.join('')}</div>` : ''}
<script nonce="${input.nonce}">
(function(){var base=${hotelClockMs(input.hotel.timezone, input.now)},start=new Date().getTime();
function pad(n){return n<10?'0'+n:''+n}
function tick(){var d=new Date(base+(new Date().getTime()-start)),el=document.getElementById('clock');if(el)el.innerHTML=pad(d.getUTCHours())+':'+pad(d.getUTCMinutes());}
setInterval(tick,5000);
setInterval(function(){try{var x=new XMLHttpRequest();x.open('GET',location.href,true);x.onreadystatechange=function(){if(x.readyState===4&&x.status===200)location.reload();};x.send();}catch(err){}},${WEB_PAGE_RELOAD_MS});
})();
</script>
</body>
</html>`;
}

/** Shown for a link that no longer works (renewed or switched off in the dashboard). */
export function renderMissingPage(): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Welcome</title></head>
<body style="margin:0;height:100vh;background:#0d0b09;color:#f4efe6;font-family:Arial,sans-serif;display:table;width:100%"><div style="display:table-cell;vertical-align:middle;text-align:center;font-size:3vh">This welcome page link no longer works.<br>Copy the current link from the dashboard: Hotels, Welcome screen.</div></body></html>`;
}

export class WebPageService {
  constructor(private readonly hotels = new HotelRepository()) {}

  /** Creates the hotel's link, or replaces it: the old address stops working at once. */
  async renew(actor: Actor, hotelId: string): Promise<WelcomeWebPageLink> {
    assertHotelAccess(actor.hotelScope, hotelId, 'Hotel');
    const hotel = await this.hotels.findById(hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    const key = randomBytes(12).toString('base64url');
    await this.hotels.update(hotelId, { web_page_key: key });
    await auditService.record(actor.ctx, { action: 'welcome.web_page_renew', entityType: 'hotel', entityId: hotelId, metadata: { replaced: Boolean(hotel.web_page_key) } });
    return { key };
  }

  /** Switches the page off: the address stops working. */
  async remove(actor: Actor, hotelId: string): Promise<WelcomeWebPageLink> {
    assertHotelAccess(actor.hotelScope, hotelId, 'Hotel');
    const hotel = await this.hotels.findById(hotelId);
    if (!hotel) throw Errors.notFound('Hotel');
    await this.hotels.update(hotelId, { web_page_key: null });
    await auditService.record(actor.ctx, { action: 'welcome.web_page_remove', entityType: 'hotel', entityId: hotelId, metadata: {} });
    return { key: null };
  }

  /** The page for a key, or null when no hotel has it. */
  async page(key: string, query: { room?: string; lang?: string }, nonce: string, now = new Date()): Promise<string | null> {
    if (!WEB_PAGE_KEY_PATTERN.test(key)) return null;
    const hotel = await this.hotels.findByWebPageKey(key);
    if (!hotel || hotel.status !== 'active') return null;
    const roomNumber = query.room?.trim().slice(0, 20);
    const [welcome, theme, room] = await Promise.all([
      welcomeService.forDevice(hotel),
      new ThemeRepository().publishedForHotel(hotel.id),
      roomNumber ? new RoomRepository().findByNumber(hotel.id, roomNumber) : Promise.resolve(undefined),
    ]);
    const stay = room ? await new StayRepository().findOpen(room.id) : undefined;
    const weather = welcome?.weather ? await welcomeService.weatherForHotel(hotel.id).catch(() => null) : null;
    const wifiQrSvg = welcome?.wifi?.showQr ? await QRCode.toString(welcome.wifi.qrPayload, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null;
    const branding = resolveBranding(hotel, theme);
    return renderWebPage({
      hotel: {
        name: hotel.name,
        timezone: hotel.timezone,
        default_language: hotel.default_language,
        welcomeMessages: parseJson<Record<string, string>>(hotel.welcome_messages) ?? {},
        logoUrl: hotelLogoUrl(hotel),
      },
      welcome,
      wallpaperUrl: branding.wallpaperUrls[0] ?? null,
      room: room ? { number: room.number } : null,
      guest: stay ? { name: stay.guest_name, language: stay.language } : null,
      weather,
      language: query.lang?.trim().slice(0, 12) || null,
      wifiQrSvg,
      now,
      nonce,
    });
  }
}

export const webPageService = new WebPageService();
