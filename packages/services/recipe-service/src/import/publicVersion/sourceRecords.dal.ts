/**
 * `recipe_source_records`: what a third-party import read from its page. The table only grows, so this class has no
 * update and no delete.
 *
 * @pattern Repository
 */
import { desc, eq, type InferInsertModel, type InferSelectModel } from 'drizzle-orm';

import type { RecipeDrizzle } from '../../database/client.js';
import { recipeSourceRecords } from '../../database/schema/recipeSourceRecords.js';
import type { RecipeTx } from '../../database/unitOfWork.js';
import type { FingerprintReadiness } from './fingerprintReadiness.js';

export type SourceRecord = InferSelectModel<typeof recipeSourceRecords>;

/** A record to write. A fingerprint is a set (ADR-0115), so the stored order is made here. */
export type NewSourceRecord = Omit<
    InferInsertModel<typeof recipeSourceRecords>,
    'id' | 'recordedAt' | 'stepShingles' | 'titleShingles'
> & {
    readonly stepShingles: ReadonlySet<bigint>;
    readonly titleShingles: ReadonlySet<bigint>;
};

/** `refused`: this process does not make the stored fingerprints, so nothing was written. */
export type InsertSourceRecordOutcome = { readonly kind: 'stored'; readonly id: string } | { readonly kind: 'refused' };

/** Ascending signed numeric order, as ADR-0115 stores a fingerprint. A set holds no two equal values. */
function ascending(hashes: ReadonlySet<bigint>): bigint[] {
    return Array.from(hashes).sort((left, right) => (left < right ? -1 : 1));
}

export class SourceRecordsDal {
    public constructor(
        private readonly db: RecipeDrizzle,
        private readonly readiness: Pick<FingerprintReadiness, 'state'>,
    ) {}

    /**
     * Write one record. It answers `refused` and does not throw, so a caller's transaction goes on without the record.
     *
     * @param tx - The open transaction of the write that the record belongs to.
     * @param record - The record.
     * @returns The id of the stored row, or `refused`.
     * @sideEffect Writes one row.
     */
    public async insert(tx: RecipeTx, record: NewSourceRecord): Promise<InsertSourceRecordOutcome> {
        if (this.readiness.state === 'differs') {
            return { kind: 'refused' };
        }

        const rows = await tx
            .insert(recipeSourceRecords)
            .values({
                ...record,
                stepShingles: ascending(record.stepShingles),
                titleShingles: ascending(record.titleShingles),
            })
            .returning({ id: recipeSourceRecords.id });
        const row = rows.at(0);

        if (row === undefined) {
            throw new Error('The insert of a source record returned no row.');
        }

        return { kind: 'stored', id: row.id };
    }

    /** @sideEffect Reads the database. */
    public async findById(id: string): Promise<SourceRecord | undefined> {
        const rows = await this.db.select().from(recipeSourceRecords).where(eq(recipeSourceRecords.id, id)).limit(1);

        return rows.at(0);
    }

    /**
     * The newest record of one evidence row. Two records of one transaction have one time, so the id breaks the tie.
     *
     * @sideEffect Reads the database.
     */
    public async findLatestByEvidence(evidenceId: string): Promise<SourceRecord | undefined> {
        const rows = await this.db
            .select()
            .from(recipeSourceRecords)
            .where(eq(recipeSourceRecords.evidenceId, evidenceId))
            .orderBy(desc(recipeSourceRecords.recordedAt), desc(recipeSourceRecords.id))
            .limit(1);

        return rows.at(0);
    }
}
