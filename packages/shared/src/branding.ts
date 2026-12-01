/**
 * Brand themes: how the TV home screen looks. A theme is edited as a draft and published as a
 * numbered version; hotels use the published version of the theme assigned to them.
 */
export const THEME_FONTS = ['sans', 'serif', 'condensed', 'light'] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

/**
 * `photo_tiles`: large photo cards for the guest menu instead of the small bronze cards.
 * `full_photo`: the photo fills the screen and the guest menu is a slim list of names on the left;
 * the photo changes to each menu item's own photo as the guest moves through the list.
 */
export const THEME_LAYOUTS = ['left', 'center', 'photo_tiles', 'full_photo'] as const;
export type ThemeLayout = (typeof THEME_LAYOUTS)[number];

export const CLOCK_FORMATS = ['24h', '12h'] as const;
export type ClockFormat = (typeof CLOCK_FORMATS)[number];

export const THEME_WALLPAPER_MAX = 10;
export const WALLPAPER_MAX_BYTES = 15 * 1024 * 1024;
/** Wallpapers are stored at TV resolution. */
export const WALLPAPER_SIZE = { width: 1920, height: 1080 } as const;
export const SLIDESHOW_MIN_SECONDS = 5;
export const SLIDESHOW_MAX_SECONDS = 3600;
export const OVERLAY_MAX_PERCENT = 80;
export const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export interface ThemeSettings {
  /** Shown behind the wallpaper and when there is none, #RRGGBB. */
  backgroundColor: string;
  textColor: string;
  /** Highlight colour; null uses each hotel's own accent colour. */
  accentColor: string | null;
  /** Darkening over the wallpaper so text stays readable, 0–80 %. */
  overlayPercent: number;
  font: ThemeFont;
  layout: ThemeLayout;
  clockFormat: ClockFormat;
  showClock: boolean;
  showRoomNumber: boolean;
  showWifi: boolean;
  showCheckout: boolean;
  /** Wallpaper file names, in display order. */
  wallpapers: string[];
  /** Seconds per wallpaper when there are several; 0 shows only the first. */
  slideshowSeconds: number;
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  backgroundColor: '#0F172A',
  textColor: '#FFFFFF',
  accentColor: null,
  overlayPercent: 35,
  font: 'sans',
  layout: 'left',
  clockFormat: '24h',
  showClock: true,
  showRoomNumber: false,
  showWifi: true,
  showCheckout: true,
  wallpapers: [],
  slideshowSeconds: 30,
};

export interface ThemeHotelRef {
  id: string;
  name: string;
}

export interface Theme {
  id: string;
  name: string;
  description: string;
  draft: ThemeSettings;
  /** Settings TVs show now; null until first published. */
  published: ThemeSettings | null;
  publishedVersion: number | null;
  publishedAt: string | null;
  hasUnpublishedChanges: boolean;
  /** URL prefix of the theme's wallpaper files, e.g. /media/themes/<id>/ */
  mediaPath: string;
  hotels: ThemeHotelRef[];
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThemeVersion {
  version: number;
  settings: ThemeSettings;
  note: string;
  publishedBy: string | null;
  publishedAt: string;
  /** Set when this version re-published an older one. */
  restoredFrom: number | null;
}

export interface CreateThemeRequest {
  name: string;
  description?: string;
  /** Start from a copy of another theme's draft (its wallpapers are copied too). */
  copyFromId?: string;
}

export interface UpdateThemeRequest {
  name?: string;
  description?: string;
  draft?: Partial<Omit<ThemeSettings, 'wallpapers'>> & { wallpapers?: string[] };
}

/** The look a TV renders, resolved from its hotel's published theme. */
export interface DeviceBranding extends Omit<ThemeSettings, 'accentColor' | 'wallpapers'> {
  themeId: string | null;
  version: number | null;
  accentColor: string;
  /** Paths under the server origin, in display order. */
  wallpaperUrls: string[];
}
