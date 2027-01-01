/**
 * The store-review rule fed by the real record (S12 U1 over U2, plan 0011): what the rule answers for the entry the
 * record really returns after finishes, after a request, and for a stored entry that cannot be trusted.
 */
import { describe, expect, it, vi } from 'vitest';

import { makeMemoryKeptPort, makeSerialRunner } from '../../src/storeReview/__fixtures__/makeMemoryKeptPort.js';
import { mayRequestReview } from '../../src/storeReview/mayRequestReview.js';
import { createStoreReviewRecord, STORE_REVIEW_KEY } from '../../src/storeReview/storeReviewRecord.js';

const ASKED = '2026-06-15T12:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;
const after = (ms: number): string => new Date(Date.parse(ASKED) + ms).toISOString();

function makeRecord(device = makeMemoryKeptPort()) {
    return createStoreReviewRecord({
        port: device.port,
        exclusive: makeSerialRunner(),
        now: () => ASKED,
        report: vi.fn(),
    });
}

/** The rule's answer for `user_a` at `now`, with every input that does not come from the record allowing. */
async function mayAsk(record: ReturnType<typeof makeRecord>, now: string): Promise<boolean> {
    return mayRequestReview({
        record: await record.read('user_a'),
        accountCreatedAt: '2026-01-01T00:00:00.000Z',
        interrupted: false,
        soonestRunningMs: undefined,
        timerRinging: false,
        timerSectionOpen: false,
        now,
    });
}

describe('mayRequestReview over the store-review record', () => {
    it('allows after the second finish, not after the first', async () => {
        const record = makeRecord();

        await record.recordFinish('user_a');
        expect(await mayAsk(record, ASKED)).toBe(false);

        await record.recordFinish('user_a');
        expect(await mayAsk(record, ASKED)).toBe(true);
    });

    it('refuses inside 120 days of a recorded request and allows at 120 days', async () => {
        const record = makeRecord();

        await record.recordFinish('user_a');
        await record.recordFinish('user_a');
        await record.recordRequest('user_a');

        expect(await mayAsk(record, after(120 * DAY_MS - 1))).toBe(false);
        expect(await mayAsk(record, after(120 * DAY_MS))).toBe(true);
    });

    it('refuses on a corrupt entry, which is not "never asked"', async () => {
        const record = makeRecord(makeMemoryKeptPort({ [STORE_REVIEW_KEY]: '{"user_a":{"finishes":"x"}}' }));

        expect(await record.read('user_a')).toBeUndefined();
        expect(await mayAsk(record, ASKED)).toBe(false);

        await record.recordFinish('user_a');
        await record.recordFinish('user_a');

        expect(await mayAsk(record, after(120 * DAY_MS - 1))).toBe(false);
    });
});
