import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PublicVersionJobPath, PublicVersionJobState } from '@kitchensink/recipe-core/public-version/job-expiry';

import { insertSourceRecord } from './erasure/insertSourceRecord.js';

/** One writing job to insert. Ages are Postgres intervals counted back from the database's `now()`. */
export interface PublicVersionJobSeed {
    readonly userId: string;
    readonly state: PublicVersionJobState;
    readonly path: PublicVersionJobPath;
    /** How long ago it ended. Without it the job has no end time. */
    readonly finishedAgo?: string;
    /** How long ago it was made and last changed state. */
    readonly age?: string;
    readonly item?: { readonly importId: string; readonly ordinal: number };
    readonly privateRecipeId?: string;
    /** Fills the three texts with this word. Without it they are NULL. */
    readonly text?: string;
    readonly pageKey?: string;
}

/**
 * Inserts one public version job with a source record of its own.
 *
 * @param db - The connection to write on.
 * @param seed - The job.
 * @returns The job's id and its source record's id.
 * @throws {Error} when an insert returns no row.
 * @sideEffect Writes a source record (it stays) and a job.
 */
export async function insertPublicVersionJob(
    db: NodePgDatabase,
    seed: PublicVersionJobSeed,
): Promise<{ id: string; sourceRecordId: string }> {
    const record = await insertSourceRecord(db, seed.pageKey);
    const text = seed.text === undefined ? null : JSON.stringify([seed.text]);
    // The table holds a reason exactly for a refused job.
    const refusal = seed.state === 'checkRefused' ? 'tooSimilar' : null;
    const age = seed.age ?? '0 seconds';
    const { rows } = await db.execute<{ id: string }>(sql`
        INSERT INTO public_version_jobs (source_record_id, page_key, user_id, state, path, finished_at, created_at,
            state_changed_at, import_item_import_id, import_item_ordinal, private_recipe_id, source_steps,
            facts_snapshot, output, refusal)
        VALUES (${record.id}, ${record.pageKey}, ${seed.userId}, ${seed.state}, ${seed.path},
            now() - ${seed.finishedAgo ?? null}::interval, now() - ${age}::interval, now() - ${age}::interval,
            ${seed.item?.importId ?? null}, ${seed.item?.ordinal ?? null}, ${seed.privateRecipeId ?? null},
            ${text}::jsonb, ${text}::jsonb, ${text}::jsonb, ${refusal})
        RETURNING id
    `);
    const id = rows.at(0)?.id;

    if (id === undefined) {
        throw new Error('test setup: the public version job insert returned no id');
    }

    return { id, sourceRecordId: record.id };
}
