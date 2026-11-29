import { afterAll } from 'vitest';
import { configure } from '@testing-library/react';
import { getAdminSocket } from '../../src/services/socket';

// What a browser has and jsdom does not, used by MUI, charts and the virtual tables.
// A desktop window (1280 px wide, light theme), so pages lay out as on a laptop.
const WIDTH = 1280;
const matches = (query: string) =>
  query.split(',').some((part) => {
    const min = /min-width:\s*([\d.]+)px/.exec(part);
    const max = /max-width:\s*([\d.]+)px/.exec(part);
    if (/prefers-color-scheme:\s*dark|prefers-reduced-motion/.test(part)) return false;
    return (!min || WIDTH >= Number(min[1])) && (!max || WIDTH <= Number(max[1]));
  });
window.matchMedia = (query: string) =>
  ({ matches: matches(query), media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
Object.defineProperty(window, 'innerWidth', { configurable: true, value: WIDTH });
if (!('ResizeObserver' in window)) {
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (window as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver = ResizeObserver;
}
window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;

afterAll(() => {
  getAdminSocket().disconnect();
});

// Pages load on demand and fetch from a real server: give findBy and waitFor time for both.
configure({ asyncUtilTimeout: 10_000 });
