/**
 * A real schema-typed Drizzle client over a pool that records each statement and answers it with the given rows, in the
 * array form that Drizzle asks `pg` for. The pool never connects.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from '../../../database/schema/index.js';
import type { RecipeDrizzle } from '../../../database/client.js';

export interface CapturedQuery {
    readonly text: string;
    readonly params: readonly unknown[];
}

export function capturingDb(rows: readonly (readonly unknown[])[] = []): {
    db: RecipeDrizzle;
    queries: CapturedQuery[];
} {
    const queries: CapturedQuery[] = [];

    const query = (config: { text: string }, params: unknown[]): Promise<{ rows: readonly (readonly unknown[])[] }> => {
        queries.push({ text: config.text.toLowerCase(), params });

        return Promise.resolve({ rows });
    };

    return { db: drizzle(Object.assign(new pg.Pool(), { query }), { schema }), queries };
}
