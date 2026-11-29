import { lazy, type ComponentType } from 'react';

/** A page loaded on first use from its own chunk. Pages are named exports; React.lazy wants a default. */
export function lazyPage<M extends Record<string, unknown>, K extends keyof M & string>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}
