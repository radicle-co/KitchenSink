/**
 * The band drain's MAINTENANCE TICK: the sweeps that run after the drain, on one pool, with their real SQL against a
 * pool double that records it. Their order is the one in the job retention paragraph of
 * `specs/003B-public-rewrite/data-model.md`.
 *
 * What it pins: the purge runs LAST (so its failure costs the other sweeps nothing), and a purge failure FAILS the tick
 * (the data is user content past its retention bound), while the gauge's own read failure does not. Since review finding 6
 * on #185-#188 the purge also publishes its count and the age of the oldest import left (ADR-0062: both with `Stage`), and
 * that age is published even when the purge fails, because it is how a broken purge shows. Since the review of #191 that
 * age is read BEFORE the purge deletes anything (a delete that hangs can no longer keep it unpublished), the purge runs in
 * its own transactions on a client of its own, and every sweep runs even when an earlier one fails.
 */
import { describe, expect, it, vi } from 'vitest';

import { logger } from '../../src/common/logger.js';
import type { EmfMetric } from '../../src/common/metrics.js';
import { runMaintenanceSweeps } from '../../src/handlers/bandDrain.js';

type Step = 'expire' | 'gauge' | 'sweep' | 'retention' | 'purge' | 'importAge' | 'other';

/** Which sweep a statement belongs to, read from its SQL. */
function stepOf(sql: string): Step {
    if (/DELETE FROM public_version_jobs/u.test(sql)) {
        return 'retention';
    }

    if (/public_version_jobs/u.test(sql)) {
        return 'sweep';
    }

    if (/DELETE FROM recipe_imports/u.test(sql)) {
        return 'purge';
    }

    if (/FROM recipe_imports/u.test(sql)) {
        return 'importAge';
    }

    if (/recipe_parse_jobs/u.test(sql) && /UPDATE|DELETE/u.test(sql)) {
        return 'expire';
    }

    if (/recipe_parse_jobs/u.test(sql)) {
        return 'gauge';
    }

    return 'other';
}

/** An entry of the job sweep's list: a job whose holder is an import item. */
function listedJob(id: string, overdueSeconds: number) {
    return {
        id,
        path: 'public',
        import_item_import_id: 'import-1',
        import_item_ordinal: 0,
        private_recipe_id: null,
        overdue_seconds: overdueSeconds,
    };
}

interface PoolOptions {
    /** The steps whose statements all fail. */
    readonly failing?: readonly Step[];
    /** What the job sweep's list read answers; nothing has expired by default. */
    readonly jobs?: readonly ReturnType<typeof listedJob>[];
    /** The id of a listed job whose write the database refuses. */
    readonly refused?: string;
}

/** What the double answers to the sweep's statements: its list, and each listed job as an expired `pending` one. */
function sweepRows(sql: string, options: PoolOptions): unknown[] | undefined {
    if (/FROM public_version_jobs job\b/u.test(sql)) {
        return [...(options.jobs ?? [])];
    }

    if (/FROM public_version_jobs WHERE/u.test(sql)) {
        return [{ state: 'pending', state_changed_at: new Date(0), now: new Date(700_000) }];
    }

    return /FROM recipe_import_items/u.test(sql) ? [{ public_attempts: 0 }] : undefined;
}

/**
 * A pool that records the sweep each statement belongs to (on the pool, or on a client it hands out) and answers every
 * other read with one zero row. `steps` leaves out the statements of no sweep ('other'), and `ended` holds the ids of the
 * jobs whose write it took.
 */
function recordingPool(options: PoolOptions = {}) {
    const steps: Step[] = [];
    const ended: unknown[] = [];

    function answer(sql: string, params: unknown[]): { rows: unknown[]; rowCount: number } {
        const step = stepOf(sql);

        if (step !== 'other') {
            steps.push(step);
        }

        if (options.failing?.includes(step) === true) {
            throw new Error(`${step} failed`);
        }

        if (/UPDATE public_version_jobs/u.test(sql)) {
            if (params[0] === options.refused) {
                throw new Error('refused');
            }

            ended.push(params[0]);
        }

        return { rows: sweepRows(sql, options) ?? [{ n: 0, age: 0, count: 0 }], rowCount: 0 };
    }

    async function query(sql: string, params: unknown[] = []) {
        // Awaited so that a throw of `answer` reaches the caller as a rejection, as the driver's does.
        await Promise.resolve();

        return answer(sql, params);
    }

    const connect = () => Promise.resolve({ query, release: () => undefined });

    return { steps, ended, pool: { query, connect } };
}

/** Each value of the job sweep's metric among what was emitted. */
function sweepAges(emitted: readonly EmfMetric[]): number[] {
    return emitted
        .filter((metric) => metric.name === 'OldestExpiredPublicVersionJobSeconds')
        .map((metric) => metric.value);
}

describe('the maintenance sweeps after the band drain (integration)', () => {
    it('runs the TTL sweep, then the stall gauge, then the job sweep, then the job retention, then the import age read, then the bulk import purge, last', async () => {
        const { steps, pool } = recordingPool();
        const emitted: EmfMetric[] = [];

        await runMaintenanceSweeps({ pool, stage: 'pr-1', emit: (metric) => emitted.push(metric) });

        const firsts = steps.filter((step, index) => step !== steps[index - 1]);

        expect(firsts.slice(-2)).toStrictEqual(['importAge', 'purge']);
        expect(firsts.indexOf('expire')).toBeLessThan(firsts.indexOf('gauge'));
        expect(firsts.indexOf('gauge')).toBeLessThan(firsts.indexOf('purge'));
        expect(firsts.indexOf('gauge')).toBeLessThan(firsts.indexOf('sweep'));
        expect(firsts.indexOf('sweep')).toBeLessThan(firsts.indexOf('retention'));
        expect(firsts.indexOf('retention')).toBeLessThan(firsts.indexOf('importAge'));
        expect(emitted.map((metric) => [metric.name, metric.stage])).toStrictEqual([
            ['OldestRunningParseJobAgeSeconds', 'pr-1'],
            ['OldestExpiredPublicVersionJobSeconds', 'pr-1'],
            ['OldestBulkImportAgeSeconds', 'pr-1'],
            ['BulkImportsPurged', 'pr-1'],
        ]);
    });

    it('⛔ fails the tick when the purge fails, after the other sweeps ran and with the import age still published', async () => {
        const { steps, pool } = recordingPool({ failing: ['purge'] });
        const emitted: EmfMetric[] = [];

        await expect(
            runMaintenanceSweeps({ pool, stage: 'pr-1', emit: (metric) => emitted.push(metric) }),
        ).rejects.toThrow('purge failed');
        expect(steps).toContain('expire');
        expect(steps).toContain('gauge');
        expect(emitted.map((metric) => metric.name)).toContain('OldestBulkImportAgeSeconds');
        expect(emitted.map((metric) => metric.name)).not.toContain('BulkImportsPurged');
    });

    it('still purges when the stall gauge cannot read (the gauge is observation, not work)', async () => {
        const { steps, pool } = recordingPool({ failing: ['gauge'] });

        await runMaintenanceSweeps({ pool, stage: 'pr-1', emit: () => undefined });

        expect(steps).toContain('purge');
    });

    it('⛔ still purges when the job retention fails, then fails the tick with its error', async () => {
        const { steps, pool } = recordingPool({ failing: ['retention'] });

        await expect(runMaintenanceSweeps({ pool, stage: 'pr-1', emit: () => undefined })).rejects.toThrow(
            'retention failed',
        );
        expect(steps).toContain('purge');
    });

    it('⛔ publishes 0 for the job sweep’s age when nothing has expired', async () => {
        const { pool } = recordingPool();
        const emitted: EmfMetric[] = [];

        await runMaintenanceSweeps({ pool, stage: 'pr-1', emit: (metric) => emitted.push(metric) });

        expect(sweepAges(emitted)).toStrictEqual([0]);
    });

    it('⛔ publishes the first job’s age before any write, also when that write fails', async () => {
        const { pool, steps } = recordingPool({ jobs: [listedJob('a', 7_200), listedJob('b', 300)], refused: 'a' });
        const emitted: EmfMetric[] = [];
        const sentBefore: number[] = [];

        const emit = (metric: EmfMetric) => {
            if (metric.name === 'OldestExpiredPublicVersionJobSeconds') {
                sentBefore.push(steps.filter((step) => step === 'sweep').length);
            }

            emitted.push(metric);
        };

        await expect(runMaintenanceSweeps({ pool, stage: 'pr-1', emit })).rejects.toThrow('could not end');
        expect(sweepAges(emitted)).toStrictEqual([7_200]);
        // Only the list had been read.
        expect(sentBefore).toStrictEqual([1]);
    });

    it('⛔ ends the other jobs when the longest overdue one is refused, and fails the tick once', async () => {
        const jobs = [listedJob('a', 900), listedJob('b', 600), listedJob('c', 300)];

        for (const tick of [1, 2]) {
            const { pool, steps, ended } = recordingPool({ jobs, refused: 'a' });

            await expect(runMaintenanceSweeps({ pool, stage: 'pr-1', emit: () => undefined })).rejects.toMatchObject({
                failed: 1,
            });
            expect([tick, ended]).toStrictEqual([tick, ['b', 'c']]);
            expect(steps).toContain('retention');
            expect(steps).toContain('purge');
        }
    });

    it('⛔ publishes no age and ends nothing when the list cannot be read, and runs the steps after it', async () => {
        const { pool, steps } = recordingPool({ failing: ['sweep'] });
        const emitted: EmfMetric[] = [];

        await expect(
            runMaintenanceSweeps({ pool, stage: 'pr-1', emit: (metric) => emitted.push(metric) }),
        ).rejects.toThrow('sweep failed');
        expect(sweepAges(emitted)).toStrictEqual([]);
        expect(steps.filter((step) => step === 'sweep')).toStrictEqual(['sweep']);
        expect(steps).toContain('retention');
        expect(steps).toContain('purge');
    });

    it('⛔ fails the tick when the job sweep gets no connection, and runs the steps after it', async () => {
        const { pool, steps } = recordingPool({ jobs: [listedJob('a', 900)] });
        const connect = vi.fn(pool.connect).mockRejectedValueOnce(new Error('no connection'));

        await expect(
            runMaintenanceSweeps({ pool: { ...pool, connect }, stage: 'pr-1', emit: () => undefined }),
        ).rejects.toThrow('no connection');
        expect(steps).toContain('retention');
        expect(steps).toContain('purge');
    });

    /** Review of #191: the sweeps ran one after another, so a TTL sweep that threw also stopped the purge. */
    it('⛔ still runs the gauge and the purge when the TTL sweep fails, then fails the tick with the sweep’s error', async () => {
        const { steps, pool } = recordingPool({ failing: ['expire'] });

        await expect(runMaintenanceSweeps({ pool, stage: 'pr-1', emit: () => undefined })).rejects.toThrow(
            'expire failed',
        );
        expect(steps).toContain('gauge');
        expect(steps).toContain('sweep');
        expect(steps).toContain('retention');
        expect(steps).toContain('purge');
    });

    it('⛔ reports both when the TTL sweep and the purge fail, each logged on its own', async () => {
        const errors = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
        const { pool } = recordingPool({ failing: ['expire', 'purge'] });

        try {
            const failure: unknown = await runMaintenanceSweeps({ pool, stage: 'pr-1', emit: () => undefined }).catch(
                (error: unknown) => error,
            );

            expect(failure).toBeInstanceOf(AggregateError);
            expect((failure as AggregateError).errors.map((error: Error) => error.message)).toStrictEqual([
                'expire failed',
                'purge failed',
            ]);
            expect(errors).toHaveBeenCalledTimes(2);
        } finally {
            errors.mockRestore();
        }
    });
});
