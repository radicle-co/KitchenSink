import { randomUUID } from 'node:crypto';

import type pg from 'pg';

import { insertRow } from './insertRow.js';

export interface SourceRecordRow {
    readonly id: string;
    readonly page_key: string;
}

/**
 * Inserts one valid source record. It can never be deleted, so each call makes its own page key.
 *
 * @param pool - The pool, or the client of an open transaction, to write on.
 * @param columns - Columns that differ from the valid record.
 * @returns The inserted row.
 * @sideEffect Writes one row that stays.
 */
export function insertSourceRecord(
    pool: pg.Pool | pg.PoolClient,
    columns: Record<string, unknown> = {},
): Promise<SourceRecordRow> {
    return insertRow<SourceRecordRow>(pool, 'recipe_source_records', {
        source_key: 'example.org',
        source_class: 'site',
        classification: 'open',
        classification_inputs: '{}',
        fingerprint_format: 1,
        fingerprint_key_version: 1,
        step_shingles: ['-9223372036854775808', '9223372036854775807'],
        title_shingles: ['1'],
        title_hash: '2',
        page_key: `https://example.org/${randomUUID()}`,
        ...columns,
    });
}
