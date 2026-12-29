import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * Inserts one valid source record. It can never be deleted, so each call makes its own page key.
 *
 * @param db - The connection to write on.
 * @returns The record's id and page key.
 * @throws {Error} when the insert returns no row.
 * @sideEffect Writes one row that stays.
 */
export async function insertSourceRecord(db: NodePgDatabase): Promise<{ id: string; pageKey: string }> {
    const pageKey = `https://example.org/${randomUUID()}`;
    const { rows } = await db.execute<{ id: string }>(sql`
        INSERT INTO recipe_source_records (source_key, source_class, classification, classification_inputs,
            fingerprint_format, fingerprint_key_version, step_shingles, title_shingles, title_hash, page_key)
        VALUES ('example.org', 'site', 'open', '{}', 1, 1, '{1}', '{1}', 1, ${pageKey}) RETURNING id
    `);
    const id = rows.at(0)?.id;

    if (id === undefined) {
        throw new Error('test setup: the source record insert returned no id');
    }

    return { id, pageKey };
}
