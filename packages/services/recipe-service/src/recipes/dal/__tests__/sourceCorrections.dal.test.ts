/**
 * Unit tests for {@link SourceCorrectionsDal} over the shared fake Drizzle client: the reads decode `origin`, the recipe write
 * names `origin` and no triple column, and the correction record keeps both sets until the contract change (ADR-0104, KTD5).
 */
import { beforeEach, describe, expect, it } from 'vitest';

import type { RecipeDrizzle } from '../../../database/client.js';
import { makeFakeDrizzle, type FakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { SourceCorrectionsDal } from '../sourceCorrections.dal.js';

const RECIPE = '11111111-1111-4111-8111-111111111111';
const TRIPLE_KEYS = ['sourceType', 'sourceKind', 'statementKind'] as const;

let control: FakeDrizzle<RecipeDrizzle>;
let dal: SourceCorrectionsDal;
// The fake's `transaction` hands the callback the fake itself, typed as the real transaction handle.
const inTx = <T>(work: (tx: Parameters<Parameters<RecipeDrizzle['transaction']>[0]>[0]) => Promise<T>): Promise<T> =>
    control.db.transaction(work);
const payload = (method: string): Record<string, unknown> =>
    control.calls.find((call) => call.method === method)?.args[0] as Record<string, unknown>;

beforeEach(() => {
    control = makeFakeDrizzle<RecipeDrizzle>();
    dal = new SourceCorrectionsDal(control.db);
});

describe('SourceCorrectionsDal reads decode origin', () => {
    // The row's triple says "own, user_created" while the origin says "web page": only a reader of origin gives the web page.
    const STALE = { sourceType: 'user_created', sourceKind: null, statementKind: null };

    it('readPreview', async () => {
        control.enqueue([{ ownerId: 'o', title: 't', visibility: 'private', origin: 'webPage', ...STALE }]);

        await expect(dal.readPreview(RECIPE)).resolves.toMatchObject({
            sourceType: 'imported_public',
            sourceKind: 'public_web',
            statementKind: 'source',
        });
    });

    it('lockRecipe', async () => {
        control.enqueue([{ ownerId: 'o', origin: 'paidSite', storedOrigin: 'paidSite', ...STALE }]);

        const row = await inTx((tx) => dal.lockRecipe(tx, RECIPE));

        expect(row).toMatchObject({ sourceType: 'imported_paid', sourceKind: 'paid_site', statementKind: 'source' });
        expect(row).not.toHaveProperty('origin');
    });

    it('answers undefined when no active recipe has that id', async () => {
        control.enqueue([]);

        await expect(inTx((tx) => dal.lockRecipe(tx, RECIPE))).resolves.toBeUndefined();
    });
});

describe('SourceCorrectionsDal writes', () => {
    it('rewriteSource names origin and none of the triple', async () => {
        await inTx((tx) =>
            dal.rewriteSource(tx, {
                recipeId: RECIPE,
                hold: false,
                provenance: {
                    sourceType: 'imported_physical',
                    sourceKind: 'book',
                    statementKind: 'source',
                    sourceUrl: null,
                    sourceAttribution: 'A cookbook',
                },
            }),
        );

        expect(payload('set')).toMatchObject({ origin: 'book', visibility: 'private' });

        for (const key of TRIPLE_KEYS) {
            expect(payload('set')).not.toHaveProperty(key);
        }
    });

    it('recordCorrection writes both sets: the triple columns stay NOT NULL until the contract change', async () => {
        await inTx((tx) =>
            dal.recordCorrection(tx, {
                recipeId: RECIPE,
                actorAccountId: 'staff-1',
                ground: 'ownerConfirmedByAccountEmail',
                reason: 'wrong answer',
                before: {
                    ownerId: 'o',
                    storedOrigin: 'own',
                    sourceType: 'user_created',
                    sourceKind: null,
                    statementKind: 'authored',
                    sourceUrl: null,
                    sourceAttribution: null,
                },
                after: {
                    sourceType: 'imported_paid',
                    sourceKind: 'paid_site',
                    statementKind: 'source',
                    sourceUrl: null,
                    sourceAttribution: 'A site',
                },
            }),
        );

        expect(payload('values')).toMatchObject({
            oldSourceType: 'user_created',
            newSourceType: 'imported_paid',
            oldOrigin: 'own',
            newOrigin: 'paidSite',
        });
    });

    it('records the stored origin of a public version, not the source a reader sees', async () => {
        await inTx((tx) =>
            dal.recordCorrection(tx, {
                recipeId: RECIPE,
                actorAccountId: 'staff-1',
                ground: 'ownerConfirmedByAccountEmail',
                reason: 'wrong answer',
                before: {
                    ownerId: 'o',
                    storedOrigin: 'commiseWritten',
                    sourceType: 'user_created',
                    sourceKind: null,
                    statementKind: null,
                    sourceUrl: null,
                    sourceAttribution: null,
                },
                after: {
                    sourceType: 'imported_paid',
                    sourceKind: 'paid_site',
                    statementKind: 'source',
                    sourceUrl: null,
                    sourceAttribution: 'A site',
                },
            }),
        );

        expect(payload('values')).toMatchObject({
            oldOrigin: 'commiseWritten',
            oldSourceType: 'commise_written',
            oldSourceKind: null,
            oldStatementKind: null,
        });
    });
});
