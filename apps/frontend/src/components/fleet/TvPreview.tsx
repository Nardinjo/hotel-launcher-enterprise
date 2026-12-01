import { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { SLIDESHOW_MIN_SECONDS, type Hotel, type ThemeFont, type ThemeSettings } from '@hle/shared';
import { responsiveImage } from '../../utils/images';

/** CSS stacks matching the Android font families the launcher uses for each option. */
export const FONT_STACK: Record<ThemeFont, { family: string; weight: number }> = {
  sans: { family: 'Roboto, "Helvetica Neue", Arial, sans-serif', weight: 400 },
  serif: { family: '"Noto Serif", Georgia, "Times New Roman", serif', weight: 400 },
  condensed: { family: '"Roboto Condensed", "Arial Narrow", sans-serif', weight: 400 },
  light: { family: 'Roboto, "Helvetica Neue", Arial, sans-serif', weight: 300 },
};

/**
 * An uploaded photo as the TV shows it (WallpaperLoader): whole, never cropped, over a soft dark
 * blur of itself where its shape differs from the screen's.
 */
export function WholePhoto({ url, width, opacity = 1 }: { url: string; width: number; opacity?: number }) {
  const img = responsiveImage(url, width);
  return (
    <Box sx={{ position: 'absolute', inset: 0, overflow: 'hidden', opacity, transition: 'opacity 1.2s ease' }}>
      <Box aria-hidden sx={{ position: 'absolute', inset: 0, backgroundImage: `url("${responsiveImage(url, 160).src}")`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'blur(14px) saturate(.85) brightness(.59)', transform: 'scale(1.15)' }} />
      <Box component="img" {...img} alt="" decoding="async" sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
    </Box>
  );
}

/** A 1080p TV is 960 dp wide, so 1 dp is 100/960 of the preview width. */
const dp = (n: number) => `${(n * 100) / 960}cqw`;

function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Index of the wallpaper on screen, advancing like the TV slideshow. */
function useSlide(count: number, seconds: number) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
    if (count < 2 || seconds === 0) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % count), Math.max(SLIDESHOW_MIN_SECONDS, seconds) * 1000);
    return () => clearInterval(t);
  }, [count, seconds]);
  return index;
}

interface Props {
  settings: ThemeSettings;
  mediaPath: string;
  /** The hotel whose name, logo, welcome text and Wi-Fi are shown; null shows the theme alone. */
  hotel: Hotel | null;
  roomNumber: string | null;
}

/** The TV home screen as the launcher draws it, scaled to the width of its container. */
export function TvPreview({ settings: s, mediaPath, hotel, roomNumber }: Props) {
  const now = useNow();
  const slide = useSlide(s.wallpapers.length, s.slideshowSeconds);
  const font = FONT_STACK[s.font];
  const accent = s.accentColor ?? hotel?.accentColor ?? '#2563EB';
  const secondary = `color-mix(in srgb, ${s.textColor} 72%, transparent)`;
  const timeZone = hotel?.timezone;
  const time = new Intl.DateTimeFormat(s.clockFormat === '12h' ? 'en-US' : 'en-GB', { hour: s.clockFormat === '12h' ? 'numeric' : '2-digit', minute: '2-digit', hour12: s.clockFormat === '12h', timeZone }).format(now).replace(/\s?[AP]M$/i, '');
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(now);
  const welcome = hotel ? (hotel.welcomeMessages[hotel.defaultLanguage]?.trim() || `Welcome to ${hotel.name}`) : 'Welcome';
  const wifi = hotel?.wifiSsid ? (hotel.wifiPassword ? `Wi-Fi ${hotel.wifiSsid} · password ${hotel.wifiPassword}` : `Wi-Fi ${hotel.wifiSsid}`) : null;
  const stay = [s.showWifi ? wifi : null, s.showCheckout && hotel ? `Check-out by ${hotel.checkOutTime}` : null].filter(Boolean).join('    ');
  const centered = s.layout === 'center';
  const fullPhoto = s.layout === 'full_photo';

  return (
    <Box
      role="img"
      aria-label="Preview of the TV home screen"
      sx={{ containerType: 'inline-size', width: '100%', aspectRatio: '16 / 9', position: 'relative', overflow: 'hidden', borderRadius: 1.5, bgcolor: s.backgroundColor, color: s.textColor, fontFamily: font.family, fontWeight: font.weight, boxShadow: 3, userSelect: 'none' }}
    >
      {s.wallpapers.map((f, i) => (
        <WholePhoto key={f} url={`${mediaPath}${f}`} width={960} opacity={i === slide ? 1 : 0} />
      ))}
      {s.wallpapers.length > 0 && <Box sx={{ position: 'absolute', inset: 0, bgcolor: '#000', opacity: s.overlayPercent / 100 }} />}
      <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, height: dp(4), bgcolor: accent }} />
      <Box sx={{ position: 'absolute', inset: 0, p: dp(48) }}>
        <Box sx={{ position: 'absolute', top: dp(48), left: dp(48) }}>
          {hotel?.logoUrl ? (
            <Box component="img" src={hotel.logoUrl} alt="" sx={{ height: dp(72), maxWidth: dp(480), objectFit: 'contain', objectPosition: 'left' }} />
          ) : (
            <Box sx={{ fontSize: dp(28), fontWeight: 700 }}>{hotel?.name ?? ''}</Box>
          )}
        </Box>
        {s.showClock && (
          <Box sx={{ position: 'absolute', top: dp(48), right: dp(48), textAlign: 'right', lineHeight: 1.1 }}>
            <Box sx={{ fontSize: dp(56), fontVariantNumeric: 'tabular-nums' }}>{time}</Box>
            <Box sx={{ fontSize: dp(20), color: secondary }}>{date}</Box>
          </Box>
        )}
        {fullPhoto && (
          <Box data-testid="preview-side-menu" aria-hidden sx={{ position: 'absolute', left: dp(48), top: dp(150), bottom: dp(40), display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: dp(6) }}>
            <Box sx={{ fontSize: dp(13), letterSpacing: '0.28em', textTransform: 'uppercase', color: '#D4B67A', mb: dp(14) }}>Good evening</Box>
            {['Watch TV', 'Restaurant', 'Spa & wellness', 'Explore the area', 'Reception', 'Wake-up alarm'].map((label, i) => (
              <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: dp(14), fontFamily: 'Georgia, "Times New Roman", serif', fontSize: dp(i === 1 ? 34 : 26), color: i === 1 ? '#F4EBDD' : 'rgba(244,235,221,.62)' }}>
                <Box sx={{ width: dp(26), height: '1px', bgcolor: i === 1 ? '#D4B67A' : 'transparent' }} />
                {label}
              </Box>
            ))}
          </Box>
        )}
        <Box sx={{ display: fullPhoto ? 'none' : 'flex', position: 'absolute', top: s.layout === 'photo_tiles' ? '30%' : '50%', transform: 'translateY(-50%)', left: dp(48), right: dp(48), flexDirection: 'column', alignItems: centered ? 'center' : 'flex-start', textAlign: centered ? 'center' : 'left' }}>
          {s.showRoomNumber && roomNumber && <Box sx={{ fontSize: dp(22), fontWeight: 700, color: accent }}>Room {roomNumber}</Box>}
          <Box sx={{ fontSize: dp(48), fontWeight: font.weight === 300 ? 300 : 700, maxWidth: dp(900), lineHeight: 1.2, whiteSpace: 'pre-line' }}>{welcome}</Box>
          {stay && <Box sx={{ fontSize: dp(20), color: secondary, mt: dp(16), whiteSpace: 'pre' }}>{stay}</Box>}
        </Box>
        {s.layout === 'photo_tiles' && (
          <Box aria-hidden sx={{ position: 'absolute', left: dp(48), right: dp(48), bottom: dp(40), display: 'flex', gap: dp(20), height: dp(300) }}>
            {['Restaurant', 'Spa', 'Pool', 'Explore', 'Watch TV'].map((label, i) => (
              <Box key={label} sx={{ flex: 1, borderRadius: dp(18), border: `${dp(i === 0 ? 3 : 1)} solid ${i === 0 ? accent : 'rgba(255,255,255,.25)'}`, bgcolor: 'rgba(0,0,0,.35)', display: 'flex', alignItems: 'flex-end', p: dp(18), fontSize: dp(22) }}>
                {label}
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}
