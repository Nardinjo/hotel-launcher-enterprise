import { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import {
  GUEST_LANGUAGES,
  localClock,
  MEALS,
  promotionsForDay,
  tileTitle,
  translate,
  welcomeLabels,
  wifiQrPayload,
  type Hotel,
  type ThemeSettings,
  type WeatherCondition,
  type WeatherReport,
  type WelcomeAssetRef,
  type WelcomeScreenSettings,
} from '@hle/shared';
import { responsiveImage } from '../../utils/images';
import { FONT_STACK, WholePhoto } from './TvPreview';

/** A 1080p TV is 960 dp wide, so 1 dp is 100/960 of the preview width. */
const dp = (n: number) => `${(n * 100) / 960}cqw`;

export const WEATHER_ICONS: Record<WeatherCondition, string> = {
  clear: '☀', partly_cloudy: '⛅', cloudy: '☁', fog: '🌫', drizzle: '🌦', rain: '🌧', snow: '❄', showers: '🌦', thunderstorm: '⛈',
};

function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export interface WelcomePreviewProps {
  settings: WelcomeScreenSettings;
  assets: Record<string, WelcomeAssetRef>;
  /** The hotel with any unsaved edits to its welcome messages, Wi-Fi and times. */
  hotel: Hotel;
  theme: ThemeSettings;
  themeMediaPath: string;
  language: string;
  guest: { name: string; roomNumber: string } | null;
  weather: WeatherReport | null;
  /** A tile shown open, as when a guest selects it. */
  openTileId?: string | null;
  onOpenTile?: (id: string | null) => void;
  now?: Date;
  /** Show the special welcome: 'returning' for a returning guest, or a seasonal welcome's id. */
  special?: string | null;
}

/** The TV welcome screen as the launcher draws it (WelcomeActivity), scaled to its container. */
export function WelcomePreview({ settings: s, assets, hotel, theme, themeMediaPath, language, guest, weather, openTileId, onOpenTile, now: fixedNow, special }: WelcomePreviewProps) {
  const liveNow = useNow();
  const now = fixedNow ?? liveNow;
  const t = welcomeLabels(language);
  const fallback = hotel.defaultLanguage;
  const font = FONT_STACK[theme.font];
  const accent = theme.accentColor ?? hotel.accentColor ?? '#2563EB';
  const text = theme.textColor;
  const secondary = `color-mix(in srgb, ${text} 72%, transparent)`;
  const card = 'rgba(15, 23, 42, 0.55)';
  // Special welcomes, as the TV picks them: the season's photo, and a returning guest's title and message first.
  const season = special && special !== 'returning' ? s.seasons.find((x) => x.id === special) : undefined;
  const returning = special === 'returning' && s.returning.enabled && guest ? s.returning : undefined;
  const specialTitle = returning ? translate(returning.title, language, fallback) || t.welcomeBack : season ? translate(season.title, language, fallback) : '';
  const specialMessage = (returning ? translate(returning.message, language, fallback) : '') || (season ? translate(season.message, language, fallback) : '');
  const photo = (season?.photoAssetId ? assets[season.photoAssetId] : undefined) ?? (s.photoAssetId ? assets[s.photoAssetId] : undefined);
  const background = photo?.url ?? (theme.wallpapers[0] ? `${themeMediaPath}${theme.wallpapers[0]}` : null);
  const timeZone = hotel.timezone;
  const time = new Intl.DateTimeFormat(theme.clockFormat === '12h' ? 'en-US' : 'en-GB', { hour: theme.clockFormat === '12h' ? 'numeric' : '2-digit', minute: '2-digit', hour12: theme.clockFormat === '12h', timeZone }).format(now).replace(/\s?[AP]M$/i, '');
  const date = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(now);
  const welcome = specialMessage || hotel.welcomeMessages[language]?.trim() || hotel.welcomeMessages[fallback]?.trim() || `${t.welcome} · ${hotel.name}`;
  const wifiOn = s.wifi.enabled && !!hotel.wifiSsid.trim();
  const phone = s.reception.phone.trim() || hotel.phone.trim();
  const receptionOn = s.reception.enabled && (!!phone || s.reception.callButton);
  const tiles = s.tiles.filter((x) => x.enabled).map((x) => ({ ...x, label: tileTitle(x, language, fallback) })).filter((x) => x.label);
  const promotions = promotionsForDay(s.promotions, localClock(timeZone, now)).filter((p) => translate(p.title, language, fallback));
  const open = tiles.find((x) => x.id === openTileId) ?? null;
  const meals = MEALS.filter((m) => s[m].enabled).map((m) => ({ key: m, startTime: s[m].startTime, endTime: s[m].endTime, note: translate(s[m].note, language, fallback) }));
  const imageOf = (id: string | null) => (id && assets[id] ? assets[id] : undefined);
  const intro = s.intro.mode === 'video' ? imageOf(s.intro.videoAssetId) : s.intro.mode === 'music' ? imageOf(s.intro.musicAssetId) : undefined;

  return (
    <Box
      role="img"
      aria-label="Preview of the TV welcome screen"
      lang={language}
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      sx={{ containerType: 'inline-size', width: '100%', aspectRatio: '16 / 9', position: 'relative', overflow: 'hidden', borderRadius: 1.5, bgcolor: theme.backgroundColor, color: text, fontFamily: font.family, fontWeight: font.weight, boxShadow: 3, userSelect: 'none', lineHeight: 1.25 }}
    >
      {background && <WholePhoto url={background} width={960} />}
      <Box sx={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(0,0,0,.72) 0%, rgba(0,0,0,.45) 55%, rgba(0,0,0,.25) 100%)', opacity: background ? 1 : 0 }} />
      <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: dp(4), bgcolor: accent }} />

      <Box sx={{ position: 'absolute', inset: 0, px: dp(40), pt: dp(28), pb: dp(28), display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr) auto', rowGap: dp(18) }}>
        {/* Top bar: logo, then language, weather and clock. */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: dp(20) }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {hotel.logoUrl ? (
              <Box component="img" src={hotel.logoUrl} alt="" sx={{ height: dp(56), maxWidth: dp(360), objectFit: 'contain', objectPosition: 'left' }} />
            ) : (
              <Box sx={{ fontSize: dp(26), fontWeight: 700 }}>{hotel.name}</Box>
            )}
          </Box>
          {s.languageSwitcher.enabled && hotel.guestLanguages.length > 1 && (
            <Box data-testid="preview-language" sx={{ border: `${dp(2)} solid ${secondary}`, borderRadius: dp(20), px: dp(14), py: dp(6), fontSize: dp(15), whiteSpace: 'nowrap' }}>
              🌐 {GUEST_LANGUAGES[language] ?? language}
            </Box>
          )}
          {s.weather.enabled && (
            <Box sx={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
              <Box sx={{ fontSize: dp(30), lineHeight: 1 }}>{weather ? `${WEATHER_ICONS[weather.condition]} ${weather.temperature}°` : '–°'}</Box>
              <Box sx={{ fontSize: dp(13), color: secondary }}>
                {[s.weather.locationName, weather ? t[`weather_${weather.condition}`] : null].filter(Boolean).join(' · ')}
              </Box>
            </Box>
          )}
          {s.clock.enabled && (
            <Box sx={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
              <Box sx={{ fontSize: dp(40), fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{time}</Box>
              <Box sx={{ fontSize: dp(13), color: secondary }}>{date}</Box>
            </Box>
          )}
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: `minmax(0, 1fr) ${dp(300)}`, columnGap: dp(28), minHeight: 0, overflow: 'hidden' }}>
          {/* Greeting, stay details and today's offers. */}
          <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
            {specialTitle && <Box data-testid="preview-special" sx={{ fontSize: dp(14), letterSpacing: '0.22em', textTransform: 'uppercase', color: '#D4B67A', mb: dp(4) }}>{returning ? '☆ ' : ''}{specialTitle}</Box>}
            {s.showRoomNumber && guest && <Box sx={{ fontSize: dp(18), fontWeight: 700, color: accent }}>{t.room} {guest.roomNumber}</Box>}
            {s.showGuestName && guest && <Box sx={{ fontSize: dp(24), mt: dp(2) }}>{t.welcome}, {guest.name}</Box>}
            <Box sx={{ fontSize: dp(30), fontWeight: font.weight === 300 ? 300 : 700, mt: dp(4), whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', flexShrink: 0 }}>{welcome}</Box>
            {(s.checkOut.enabled || meals.length > 0) && (
              <Box sx={{ display: 'flex', gap: dp(10), mt: dp(12), flexWrap: 'wrap', fontSize: dp(14) }}>
                {s.checkOut.enabled && <Box sx={{ bgcolor: card, borderRadius: dp(8), px: dp(12), py: dp(6) }}>{t.checkOut} · <b>{hotel.checkOutTime}</b></Box>}
                {meals.map((m) => (
                  <Box key={m.key} sx={{ bgcolor: card, borderRadius: dp(8), px: dp(12), py: dp(6) }}>
                    {t[m.key]} · <b>{m.startTime}–{m.endTime}</b>{m.note ? ` · ${m.note}` : ''}
                  </Box>
                ))}
              </Box>
            )}
            {promotions.length > 0 && (
              <Box sx={{ mt: dp(14) }}>
                <Box sx={{ fontSize: dp(12), color: secondary, mb: dp(6), textTransform: 'uppercase', letterSpacing: '.08em' }}>{t.todaysOffers}</Box>
                <Box sx={{ display: 'flex', gap: dp(10) }}>
                  {promotions.slice(0, 2).map((p) => {
                    const img = imageOf(p.imageAssetId);
                    return (
                      <Box key={p.id} sx={{ flex: '1 1 0', display: 'flex', gap: dp(10), bgcolor: card, borderRadius: dp(10), p: dp(10), borderInlineStart: `${dp(4)} solid ${accent}`, minWidth: 0, alignItems: 'center' }}>
                        {img && <Box component="img" {...responsiveImage(img.thumbnailUrl ?? img.url, 160)} alt="" sx={{ width: dp(56), height: dp(56), objectFit: 'cover', borderRadius: dp(6), flexShrink: 0 }} />}
                        <Box sx={{ minWidth: 0 }}>
                          <Box sx={{ fontSize: dp(15), fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{translate(p.title, language, fallback)}</Box>
                          {p.startTime !== p.endTime && <Box sx={{ fontSize: dp(12), color: accent, fontWeight: 700 }}>{p.startTime}–{p.endTime}</Box>}
                          <Box sx={{ fontSize: dp(12), color: secondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{translate(p.body, language, fallback)}</Box>
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            )}
          </Box>

          {/* Wi-Fi and reception cards. */}
          <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: dp(12), minHeight: 0 }}>
            {wifiOn && (
              <Box sx={{ bgcolor: card, borderRadius: dp(12), p: dp(14), display: 'flex', gap: dp(14), alignItems: 'center' }}>
                {s.wifi.showQr && (
                  <Box sx={{ bgcolor: '#fff', p: dp(6), borderRadius: dp(6), lineHeight: 0, flexShrink: 0 }}>
                    <QRCodeSVG value={wifiQrPayload(hotel.wifiSsid, hotel.wifiPassword, s.wifi.security)} size={256} style={{ width: dp(60), height: dp(60) }} aria-label="Wi-Fi QR code" />
                  </Box>
                )}
                <Box sx={{ minWidth: 0, fontSize: dp(13) }}>
                  <Box sx={{ fontSize: dp(17), fontWeight: 700 }}>{t.wifi}</Box>
                  {/* The QR code carries the network and password; they are written out only without it. */}
                  {!s.wifi.showQr && (
                    <>
                      <Box sx={{ color: secondary }}>{t.network}</Box>
                      <Box sx={{ fontWeight: 700, wordBreak: 'break-all' }}>{hotel.wifiSsid}</Box>
                    </>
                  )}
                  {!s.wifi.showQr && hotel.wifiPassword && s.wifi.security !== 'nopass' && (
                    <>
                      <Box sx={{ color: secondary }}>{t.password}</Box>
                      <Box sx={{ fontWeight: 700, wordBreak: 'break-all' }}>{hotel.wifiPassword}</Box>
                    </>
                  )}
                  {s.wifi.showQr && <Box sx={{ color: secondary, fontSize: dp(11), mt: dp(4) }}>{t.scanToConnect}</Box>}
                </Box>
              </Box>
            )}
            {receptionOn && (
              <Box sx={{ bgcolor: card, borderRadius: dp(12), p: dp(14), fontSize: dp(13) }}>
                <Box sx={{ fontSize: dp(17), fontWeight: 700 }}>{t.reception}</Box>
                {phone && <Box>{t.dial} <b>{phone}</b>{s.reception.extension.trim() ? ` · ${t.extension} ${s.reception.extension.trim()}` : ''}</Box>}
                {!phone && s.reception.extension.trim() && <Box>{t.extension} <b>{s.reception.extension.trim()}</b></Box>}
                {s.reception.callButton && <Box sx={{ mt: dp(10), bgcolor: accent, color: '#fff', borderRadius: dp(8), py: dp(8), textAlign: 'center', fontWeight: 700 }}>☎ {t.callReception}</Box>}
              </Box>
            )}
          </Box>
        </Box>

        {/* Quick tiles and Continue. */}
        <Box sx={{ display: 'flex', gap: dp(12), alignItems: 'stretch' }}>
          {tiles.map((x) => {
            const img = imageOf(x.imageAssetId);
            return (
              <Box
                key={x.id}
                component={onOpenTile ? 'button' : 'div'}
                type={onOpenTile ? 'button' : undefined}
                onClick={onOpenTile ? () => onOpenTile(x.id) : undefined}
                aria-label={onOpenTile ? `Open ${x.label}` : undefined}
                sx={{ all: 'unset', cursor: onOpenTile ? 'pointer' : 'default', position: 'relative', flex: '1 1 0', minWidth: 0, height: dp(88), borderRadius: dp(12), overflow: 'hidden', bgcolor: card, outline: open?.id === x.id ? `${dp(3)} solid ${accent}` : 'none' }}
              >
                {img && <Box component="img" {...responsiveImage(img.thumbnailUrl ?? img.url, 240)} alt="" sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.55 }} />}
                <Box sx={{ position: 'absolute', insetInline: dp(12), bottom: dp(10), fontSize: dp(15), fontWeight: 700, textShadow: '0 1px 3px rgba(0,0,0,.6)', lineHeight: 1.15 }}>{x.label}</Box>
              </Box>
            );
          })}
          <Box sx={{ width: dp(150), flexShrink: 0, height: dp(88), borderRadius: dp(12), bgcolor: accent, color: '#fff', display: 'grid', placeItems: 'center', fontSize: dp(18), fontWeight: 700 }}>{t.continue} ›</Box>
        </Box>
      </Box>

      {intro && (
        <Box sx={{ position: 'absolute', bottom: dp(122), insetInlineEnd: dp(40), fontSize: dp(12), color: secondary }}>
          {s.intro.mode === 'video' ? `▶ ${intro.name}` : `♪ ${intro.name}`}
        </Box>
      )}

      {open && (
        <Box data-testid="preview-tile" sx={{ position: 'absolute', inset: 0, bgcolor: 'rgba(2,6,23,.92)', p: dp(40), display: 'flex', gap: dp(28) }}>
          <Box sx={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <Box sx={{ fontSize: dp(14), color: accent, fontWeight: 700 }}>{t.hotelGuide}</Box>
            <Box sx={{ fontSize: dp(34), fontWeight: 700, mb: dp(10) }}>{open.label}</Box>
            <Box sx={{ fontSize: dp(16), whiteSpace: 'pre-line', color: secondary, mb: dp(12) }}>{translate(open.body, language, fallback)}</Box>
            {open.items.slice(0, 8).map((i, n) => (
              <Box key={n} sx={{ display: 'flex', gap: dp(12), py: dp(5), borderBottom: '1px solid rgba(255,255,255,.12)', fontSize: dp(15) }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <b>{translate(i.name, language, fallback)}</b>
                  {translate(i.description, language, fallback) && <Box component="span" sx={{ color: secondary }}> · {translate(i.description, language, fallback)}</Box>}
                </Box>
                <Box sx={{ fontWeight: 700 }}>{i.price}</Box>
              </Box>
            ))}
            <Box sx={{ mt: dp(14), fontSize: dp(14), color: secondary }}>‹ {t.back}</Box>
          </Box>
          {imageOf(open.imageAssetId) && (
            <Box component="img" {...responsiveImage(imageOf(open.imageAssetId)!.url, 480)} alt="" sx={{ width: dp(360), height: dp(240), objectFit: 'cover', borderRadius: dp(12) }} />
          )}
        </Box>
      )}
    </Box>
  );
}
