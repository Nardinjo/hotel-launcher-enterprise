import type { Express } from 'express';

export interface RouteInfo {
  method: string;
  /** Full path under /api/v1, with Express parameters (`/hotels/:id`). */
  path: string;
}

interface Layer {
  rawPath?: string;
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
}

/** Every route the app answers, read from Express's own router, under the given prefix. */
export function listRoutes(app: Express, prefix = '/api/v1'): RouteInfo[] {
  const out: RouteInfo[] = [];
  const walk = (stack: Layer[], base: string) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const [method, on] of Object.entries(layer.route.methods)) if (on && method !== '_all') out.push({ method: method.toUpperCase(), path: base + layer.route.path });
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, base + (layer.rawPath && layer.rawPath !== '/' ? layer.rawPath : ''));
      }
    }
  };
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack, '');
  const unique = new Map(out.filter((r) => r.path.startsWith(prefix)).map((r) => [`${r.method} ${r.path}`, { method: r.method, path: r.path.slice(prefix.length).replace(/(.)\/$/, '$1') || '/' }]));
  return [...unique.values()];
}
