import { IMAGE_VARIANT_WIDTHS } from '@hle/shared';

/** Image types the server accepts for logos, wallpapers and app icons. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * `src`, `srcSet` and `sizes` for an uploaded image shown at about `cssWidth` pixels: the browser
 * picks a smaller copy the server makes (WebP when supported) instead of the full-size file the
 * TVs get. Images from elsewhere are returned as they are.
 */
export function responsiveImage(url: string, cssWidth: number): { src: string; srcSet?: string; sizes?: string } {
  if (!url.startsWith('/media/')) return { src: url };
  const widths = IMAGE_VARIANT_WIDTHS.filter((w) => w >= cssWidth / 2 && w <= cssWidth * 3);
  const fallback = IMAGE_VARIANT_WIDTHS.find((w) => w >= cssWidth) ?? IMAGE_VARIANT_WIDTHS.at(-1)!;
  const sized = (w: number) => `${url}${url.includes('?') ? '&' : '?'}w=${w}`;
  return { src: sized(fallback), srcSet: widths.map((w) => `${sized(w)} ${w}w`).join(', '), sizes: `${cssWidth}px` };
}
