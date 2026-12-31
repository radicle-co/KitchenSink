import { describe, expect, it } from 'vitest';

import type { FingerprintReadinessState } from '../fingerprintReadiness.js';
import { SourceRecordsDal, type NewSourceRecord } from '../sourceRecords.dal.js';
import { capturingDb } from './capturingDb.js';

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

function dalAnswering(state: FingerprintReadinessState, rows: readonly (readonly unknown[])[] = [[RECORD_ID]]) {
    const { db, queries } = capturingDb(rows);

    return { dal: new SourceRecordsDal(db, { state }), db, queries };
}

describe('SourceRecordsDal.insert', () => {
    it('stores each set of hashes in ascending signed order', async () => {
        const { dal, db, queries } = dalAnswering('ready');

        await expect(dal.insert(db, record)).resolves.toEqual({ kind: 'stored', id: RECORD_ID });
        expect(queries).toHaveLength(1);
        expect(queries.at(0)?.params).toContain('{-9,-1,10,9007199254740993}');
        expect(queries.at(0)?.params).toContain('{-2,2}');
    });

    it('stores when only the Unicode version differs', async () => {
        const { dal, db, queries } = dalAnswering('unicodeDiffers');

        await expect(dal.insert(db, record)).resolves.toEqual({ kind: 'stored', id: RECORD_ID });
        expect(queries).toHaveLength(1);
    });

    it('refuses without a statement when the fingerprints differ', async () => {
        const { dal, db, queries } = dalAnswering('differs');

        await expect(dal.insert(db, record)).resolves.toEqual({ kind: 'refused' });
        expect(queries).toEqual([]);
    });
});

describe('SourceRecordsDal reads', () => {
    it('reads the latest record of an evidence row, with the id breaking a tie', async () => {
        const { dal, queries } = dalAnswering('ready', []);

        await expect(dal.findLatestByEvidence(RECORD_ID)).resolves.toBeUndefined();
        expect(queries.at(0)?.text).toMatch(/order by .*"recorded_at" desc, .*"id" desc limit/u);
        expect(queries.at(0)?.params).toContain(RECORD_ID);
    });

    it('answers nothing for an id that is not there', async () => {
        const { dal } = dalAnswering('ready', []);

        await expect(dal.findById(RECORD_ID)).resolves.toBeUndefined();
    });
});
