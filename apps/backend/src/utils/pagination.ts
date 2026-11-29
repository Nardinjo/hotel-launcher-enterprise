import { z } from 'zod';
import type { Knex } from 'knex';
import type { Paginated } from '@hle/shared';

export const MAX_PAGE_SIZE = 200;

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
});

export function listQuerySchema<const S extends readonly [string, ...string[]]>(sortable: S, defaultSort: S[number]) {
  return pageQuerySchema.extend({
    sort: z.enum(sortable).default(defaultSort),
    order: z.enum(['asc', 'desc']).default('asc'),
    search: z.string().trim().max(200).optional(),
  });
}

export interface PageRequest {
  page: number;
  pageSize: number;
}

/** Escapes LIKE wildcards so user input is matched literally. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Case-insensitive LIKE that behaves the same on SQLite and PostgreSQL. */
export function whereILike(qb: Knex.QueryBuilder, column: string, term: string): Knex.QueryBuilder {
  return qb.orWhereRaw(`LOWER(??) LIKE ? ESCAPE '\\'`, [column, likePattern(term.toLowerCase())]);
}

export async function paginate<Row, Out>(
  base: Knex.QueryBuilder,
  page: PageRequest,
  orderBy: { column: string; order: 'asc' | 'desc' }[],
  map: (rows: Row[]) => Promise<Out[]> | Out[],
): Promise<Paginated<Out>> {
  const countRow = (await base.clone().clearSelect().clearOrder().count({ total: '*' }).first()) as { total: number | string } | undefined;
  const total = Number(countRow?.total ?? 0);
  let q = base.clone();
  for (const o of orderBy) q = q.orderBy(o.column, o.order);
  const rows = (await q.limit(page.pageSize).offset((page.page - 1) * page.pageSize)) as Row[];
  return {
    data: await map(rows),
    meta: { page: page.page, pageSize: page.pageSize, total, totalPages: Math.max(1, Math.ceil(total / page.pageSize)) },
  };
}
