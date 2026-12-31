import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { orderBySql } from '../../../__testing__/orderBySql.js';
import { statements } from '../../../__testing__/statements.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import type { FingerprintReadinessState } from '../fingerprintReadiness.js';
import { SourceRecordsDal, type NewSourceRecord } from '../sourceRecords.dal.js';

const RECORD_ID = '00000000-0000-4000-8000-000000000001';

const record: NewSourceRecord = {
    sourceKey: 'example.org',
    sourceClass: 'site',
    classification: 'thirdParty',
    classificationInputs: {},
    fingerprintFormat: 1,
    fingerprintKeyVersion: 1,
    stepShingles: new Set([10n, -1n, 9007199254740993n, -9n]),
    titleShingles: new Set([2n, -2n]),
    titleHash: -5n,
    pageKey: 'https://example.org/soup',
};

function setup(state: FingerprintReadinessState = 'ready') {
    const fake = makeFakeDrizzle<RecipeDrizzle>();

    return { fake, dal: new SourceRecordsDal(fake.db, { state }) };
}

describe('SourceRecordsDal.insert', () => {
    it('stores each set of hashes in ascending signed order', async () => {
        const { fake, dal } = setup();

        fake.enqueue([{ id: RECORD_ID }]);

        await expect(dal.insert(fake.db, record)).resolves.toEqual({ kind: 'stored', id: RECORD_ID });
        expect(fake.calls.find((call) => call.method === 'values')?.args.at(0)).toMatchObject({
            stepShingles: [-9n, -1n, 10n, 9007199254740993n],
            titleShingles: [-2n, 2n],
            titleHash: -5n,
        });
    });

    it('stores when only the Unicode version differs', async () => {
        const { fake, dal } = setup('unicodeDiffers');

        fake.enqueue([{ id: RECORD_ID }]);

        await expect(dal.insert(fake.db, record)).resolves.toEqual({ kind: 'stored', id: RECORD_ID });
    });

    it('refuses without a statement when the fingerprints differ', async () => {
        const { fake, dal } = setup('differs');

        await expect(dal.insert(fake.db, record)).resolves.toEqual({ kind: 'refused' });
        expect(fake.calls).toEqual([]);
    });

    it('throws when the insert answers no row', async () => {
        const { fake, dal } = setup();

        fake.enqueue([]);

        await expect(dal.insert(fake.db, record)).rejects.toThrow('returned no row');
    });
});

describe('SourceRecordsDal reads', () => {
    it('reads the latest record of an evidence row, with the id breaking a tie', async () => {
        const { fake, dal } = setup();

        fake.enqueue([]);

        await expect(dal.findLatestByEvidence(RECORD_ID)).resolves.toBeUndefined();
        expect(fake.calls.find((call) => call.method === 'limit')?.args).toEqual([1]);
        expect(orderBySql(fake.calls)).toEqual([
            '"recipe_source_records"."recorded_at" desc',
            '"recipe_source_records"."id" desc',
        ]);
        expect(statements(fake, 'where')).toEqual([
            { text: '"recipe_source_records"."evidence_id" = $1', params: [RECORD_ID] },
        ]);
    });

    it('reads one record by its id', async () => {
        const { fake, dal } = setup();

        fake.enqueue([{ id: RECORD_ID }]);

        await expect(dal.findById(RECORD_ID)).resolves.toEqual({ id: RECORD_ID });
        expect(statements(fake, 'where')).toEqual([{ text: '"recipe_source_records"."id" = $1', params: [RECORD_ID] }]);
    });
});
