/**
 * The record of the first timer's hint.
 *
 * Mutation lens: answer "not shown" on a failed read, write another key, or forget to report a failure, and a row fails.
 */
import { describe, expect, it, vi } from 'vitest';

import { makeMemoryKeptPort } from '../../storeReview/__fixtures__/makeMemoryKeptPort.js';
import { COOKING_HINT_KEY, createCookingHintRecord } from '../hintRecord.js';

const record = () => {
    const kept = makeMemoryKeptPort();
    const report = vi.fn();

    return { kept, report, hint: createCookingHintRecord({ port: kept.port, report }) };
};

describe('createCookingHintRecord', () => {
    it('says the hint was not shown until it is marked, under its own key', async () => {
        const { hint, kept } = record();

        await expect(hint.wasShown()).resolves.toBe(false);
        await hint.markShown();
        await expect(hint.wasShown()).resolves.toBe(true);
        expect(COOKING_HINT_KEY).toBe('commise.cookingHint.v1');
        expect([...kept.data.keys()]).toEqual([COOKING_HINT_KEY]);
    });

    it('answers shown when the storage cannot be read, so the hint is not repeated', async () => {
        const { hint, kept, report } = record();
        kept.state.failReads = true;

        await expect(hint.wasShown()).resolves.toBe(true);
        expect(report).toHaveBeenCalledTimes(1);
    });

    it('reports a write that fails and does not reject', async () => {
        const { hint, kept, report } = record();
        kept.state.failWrites = true;

        await expect(hint.markShown()).resolves.toBeUndefined();
        expect(report).toHaveBeenCalledTimes(1);
    });
});
