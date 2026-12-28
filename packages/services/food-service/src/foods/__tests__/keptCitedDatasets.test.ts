/**
 * The kept answer in front of the cited-dataset read: one database read a minute, however many callers ask. The clock
 * is the test's, and the read is a counting double.
 *
 * @module
 */
import { describe, expect, it, vi } from 'vitest';

import type { CitedDataset } from '../domain/citedSources.js';
import { KeptCitedDatasets } from '../keptCitedDatasets.js';

const ROWS: CitedDataset[] = [{ dataset: 'ciqual', converted: false }];

/** A counting read and a clock the test moves. */
function makeSubject() {
    let now = 1_000;
    const listCitedDatasets = vi.fn((): Promise<CitedDataset[]> => Promise.resolve(ROWS));
    const kept = new KeptCitedDatasets({ listCitedDatasets }, { now: () => now });

    return {
        kept,
        listCitedDatasets,
        pass: (ms: number): void => {
            now += ms;
        },
    };
}

describe('KeptCitedDatasets', () => {
    it('reads once for two callers inside a minute', async () => {
        const { kept, listCitedDatasets, pass } = makeSubject();

        await expect(kept.listCitedDatasets()).resolves.toEqual(ROWS);
        pass(59_000);
        await expect(kept.listCitedDatasets()).resolves.toEqual(ROWS);

        expect(listCitedDatasets).toHaveBeenCalledTimes(1);
    });

    it('reads once for two callers that ask at the same moment', async () => {
        const { kept, listCitedDatasets } = makeSubject();

        await expect(Promise.all([kept.listCitedDatasets(), kept.listCitedDatasets()])).resolves.toEqual([ROWS, ROWS]);

        expect(listCitedDatasets).toHaveBeenCalledTimes(1);
    });

    it('reads again after a minute', async () => {
        const { kept, listCitedDatasets, pass } = makeSubject();

        await kept.listCitedDatasets();
        pass(60_001);
        await kept.listCitedDatasets();

        expect(listCitedDatasets).toHaveBeenCalledTimes(2);
    });

    it('gives a failed read to the caller and does not keep it', async () => {
        const { kept, listCitedDatasets } = makeSubject();
        listCitedDatasets.mockRejectedValueOnce(new Error('database unavailable'));

        await expect(kept.listCitedDatasets()).rejects.toThrow('database unavailable');
        await expect(kept.listCitedDatasets()).resolves.toEqual(ROWS);

        expect(listCitedDatasets).toHaveBeenCalledTimes(2);
    });
});
