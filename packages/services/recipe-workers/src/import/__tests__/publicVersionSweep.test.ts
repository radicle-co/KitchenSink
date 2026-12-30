/**
 * The sweep that ends expired public version jobs.
 *
 * What the database does with its statements is proved by the LOCAL e2e (`tests/e2e/import/publicVersionSweep.e2e.test.ts`).
 * This tier proves the write policy, the statement's parameters, the metric, the time budget, the transaction and what
 * leaves the step when a job cannot be ended.
 */
import { inspect } from 'node:util';

import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';

import type { PublicVersionJobState } from '@kitchensink/recipe-core/public-version/job-expiry';

import { logger } from '../../common/logger.js';
import type { EmfMetric } from '../../common/metrics.js';
import {
    expiryWrite,
    isPublicVersionSweepError,
    readExpiredJobs,
    runPublicVersionSweep,
    type ExpiredJob,
} from '../publicVersionSweep.js';

const WRITE = /^UPDATE public_version_jobs/u;

/** An expired entry of a job with an import item for a holder. */
function makeJob(id: string): ExpiredJob {
    return {
        id,
        path: 'public',
        import_item_import_id: 'import-1',
        import_item_ordinal: 0,
        private_recipe_id: null,
        overdue_seconds: 120,
    };
}

interface Options {
    /** What a statement that writes a job does. */
    readonly onWrite?: () => never;
    readonly rollbackFails?: boolean;
    /** The item is held by somebody else. */
    readonly holderLocked?: boolean;
    /** The connection dies once this many transactions have committed. */
    readonly diesAfter?: number;
    /** When the job's state last changed, as read under its lock: long ago unless given. */
    readonly changedAt?: Date;
}

/** A pool that lists `jobs` and answers the transaction of each as an expired `pending` job with no attempt yet. */
function sweepPool(jobs: readonly ExpiredJob[], options: Options = {}) {
    const sent: string[] = [];
    const release = vi.fn<(destroy?: Error | boolean) => void>();

    const answer = (text: string): { rows: unknown[] } => {
        const statement = text.trim().replace(/\s+/gu, ' ');

        sent.push(statement);

        if (sent.filter((earlier) => earlier === 'COMMIT').length === options.diesAfter && statement !== 'COMMIT') {
            throw new Error('connection terminated');
        }

        if (statement === 'ROLLBACK' && options.rollbackFails === true) {
            throw new Error('connection terminated');
        }

        if (WRITE.test(statement)) {
            options.onWrite?.();
        }

        if (/FROM recipe_import_items/u.test(statement)) {
            return { rows: options.holderLocked === true ? [] : [{ public_attempts: 0 }] };
        }

        if (/FROM public_version_jobs/u.test(statement)) {
            return {
                rows: [
                    {
                        state: 'pending',
                        state_changed_at: options.changedAt ?? new Date(0),
                        now: new Date(700_000),
                    },
                ],
            };
        }

        return { rows: [] };
    };

    const client = {
        query: vi.fn(async (text: string) => {
            // Awaited so that a throw of `answer` reaches the caller as a rejection, as the driver's does.
            await Promise.resolve();

            return answer(text);
        }),
        release,
    };
    const pool = {
        query: vi.fn<(text: string, params: unknown[]) => Promise<{ rows: unknown[] }>>(() =>
            Promise.resolve({ rows: [...jobs] }),
        ),
        connect: vi.fn(() => Promise.resolve(client)),
    };

    return { pool, client, sent, release };
}

function deps(pool: ReturnType<typeof sweepPool>['pool'], emit: (metric: EmfMetric) => void = () => undefined) {
    return { pool, stage: 'pr-1', emit };
}

describe('expiryWrite', () => {
    it.each<[PublicVersionJobState, PublicVersionJobState, number | undefined, number | undefined, boolean]>([
        ['pending', 'failed', 0, 1, false],
        ['pending', 'failed', 1, 2, false],
        ['pending', 'failed', 2, 3, true],
        ['pending', 'failed', 3, 3, true],
        ['writing', 'failed', 1, 1, false],
        ['writing', 'failed', 3, 3, true],
        ['pending', 'failed', undefined, undefined, false],
        ['writing', 'failed', undefined, undefined, false],
        ['ready', 'cancelled', 1, 1, true],
        ['checkRefused', 'cancelled', 1, 1, true],
        ['failed', 'cancelled', undefined, undefined, true],
    ])('%s to %s with %s attempts: %s attempts, final %s', (from, to, held, attempts, isFinal) => {
        expect(expiryWrite(from, to, held)).toStrictEqual({ attempts, isFinal });
    });
});

describe('readExpiredJobs', () => {
    it('⛔ takes the states, their windows and the limit as parameters, and repeats none of them in its text', async () => {
        const { pool } = sweepPool([]);

        await readExpiredJobs(pool);

        const [text, params] = pool.query.mock.calls.at(0) ?? ['', []];

        expect(params).toStrictEqual([
            ['pending', 'writing', 'ready', 'checkRefused', 'failed'],
            [600_000, 600_000, 86_400_000, 86_400_000, 86_400_000],
            1_000,
        ]);
        expect(text).not.toMatch(/600000|600_000|86400|pending|writing|ready|checkRefused|failed/u);
    });
});

describe('runPublicVersionSweep', () => {
    it('⛔ publishes the first row’s overdue time under the exact namespace and name, before it changes anything', async () => {
        const { pool, client } = sweepPool([makeJob('a'), makeJob('b')]);
        const emitted: EmfMetric[] = [];

        await runPublicVersionSweep(
            deps(pool, (metric) => {
                expect(client.query).not.toHaveBeenCalled();
                emitted.push(metric);
            }),
        );

        expect(emitted).toStrictEqual([
            {
                namespace: 'Commise/PublicVersion',
                name: 'OldestExpiredPublicVersionJobSeconds',
                unit: 'Seconds',
                stage: 'pr-1',
                value: 120,
            },
        ]);
    });

    it('publishes 0 and takes no connection when nothing expired', async () => {
        const { pool } = sweepPool([]);
        const emitted: EmfMetric[] = [];

        await runPublicVersionSweep(deps(pool, (metric) => emitted.push(metric)));

        expect(emitted.map((metric) => metric.value)).toStrictEqual([0]);
        expect(pool.connect).not.toHaveBeenCalled();
    });

    it('⛔ locks the item and then the job, both with SKIP LOCKED, and writes in the same transaction', async () => {
        const { pool, sent, release } = sweepPool([makeJob('a')]);

        await runPublicVersionSweep(deps(pool));

        expect(sent.map((statement) => statement.split(' ').slice(0, 2).join(' '))).toStrictEqual([
            'BEGIN',
            'SELECT public_attempts',
            'SELECT state,',
            'UPDATE recipe_import_items',
            'UPDATE public_version_jobs',
            'COMMIT',
        ]);
        expect(sent.slice(1, 3).every((statement) => statement.endsWith('FOR UPDATE SKIP LOCKED'))).toBe(true);
        expect(sent.filter((statement) => statement.includes('payload'))).toStrictEqual([]);
        expect(release).toHaveBeenCalledWith(false);
    });

    it('⛔ locks only the job when it has no holder, and still ends it', async () => {
        const { pool, sent } = sweepPool([{ ...makeJob('a'), import_item_import_id: null, import_item_ordinal: null }]);

        await runPublicVersionSweep(deps(pool));

        expect(sent.map((statement) => statement.split(' ').slice(0, 2).join(' '))).toStrictEqual([
            'BEGIN',
            'SELECT state,',
            'UPDATE public_version_jobs',
            'COMMIT',
        ]);
    });

    it('⛔ writes nothing for a job that moved on since it was listed', async () => {
        const { pool, sent } = sweepPool([makeJob('a')], { changedAt: new Date(700_000) });

        await runPublicVersionSweep(deps(pool));

        expect(sent.filter((statement) => statement.startsWith('UPDATE'))).toStrictEqual([]);
    });

    it('skips a job whose holder is held, ends its transaction and does not call it a failure', async () => {
        const { pool, sent } = sweepPool([makeJob('a')], { holderLocked: true });

        await expect(runPublicVersionSweep(deps(pool))).resolves.toBeUndefined();
        expect(sent.map((statement) => statement.split(' ')[0])).toStrictEqual(['BEGIN', 'SELECT', 'COMMIT']);
    });

    it('starts no new job once 5 seconds have passed', async () => {
        const { pool, sent } = sweepPool([makeJob('a'), makeJob('b'), makeJob('c')]);
        let now = 0;

        await runPublicVersionSweep({
            ...deps(pool),
            clock: () => {
                const read = now;

                now += 2_500;

                return read;
            },
        });

        expect(sent.filter((statement) => statement === 'BEGIN')).toHaveLength(2);
    });

    it('⛔ stops and destroys a connection that died between two jobs', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const { pool, sent, release } = sweepPool([makeJob('a'), makeJob('b'), makeJob('c')], { diesAfter: 1 });

        try {
            await expect(runPublicVersionSweep(deps(pool))).rejects.toMatchObject({ failed: 1 });
            expect(sent.filter((statement) => statement === 'BEGIN')).toHaveLength(2);
            expect(release).toHaveBeenCalledWith(true);
        } finally {
            warn.mockRestore();
        }
    });

    describe('when a job cannot be ended', () => {
        const PLANTED = 'PLANTED-COOK-TEXT';

        function refusal(): never {
            const error = new pg.DatabaseError(`violates check ${PLANTED}`, 1, 'error');

            error.code = '23514';
            error.constraint = 'some_check';
            error.detail = `Failing row contains (${PLANTED}).`;

            throw error;
        }

        async function failureOf(run: Promise<void>): Promise<unknown> {
            return run.then(
                () => undefined,
                (error: unknown) => error,
            );
        }

        it('⛔ tries every job, then fails once with counts and kinds and none of the database’s text', async () => {
            const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
            const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
            const { pool, sent } = sweepPool(ids.map(makeJob), { onWrite: refusal });

            try {
                const failure = await failureOf(runPublicVersionSweep(deps(pool)));

                expect(isPublicVersionSweepError(failure)).toBe(true);
                expect(failure).toMatchObject({ failed: 7, kinds: { '23514 some_check': 7 } });
                expect(sent.filter((statement) => statement === 'ROLLBACK')).toHaveLength(7);
                expect(warn.mock.calls.map(([, attributes]) => attributes)).toStrictEqual([
                    { failed: 7, kinds: { '23514 some_check': 7 }, jobIds: ['a', 'b', 'c', 'd', 'e'] },
                ]);
                expect(inspect([failure, warn.mock.calls], { depth: null, showHidden: true })).not.toContain(PLANTED);
            } finally {
                warn.mockRestore();
            }
        });

        it('names an error that is not the database’s by its class, never by its message', async () => {
            const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
            const { pool } = sweepPool([makeJob('a')], {
                onWrite: () => {
                    throw new TypeError(PLANTED);
                },
            });

            try {
                const failure = await failureOf(runPublicVersionSweep(deps(pool)));

                expect(failure).toMatchObject({ failed: 1, kinds: { 'unknown:TypeError': 1 } });
                expect(inspect([failure, warn.mock.calls], { depth: null, showHidden: true })).not.toContain(PLANTED);
            } finally {
                warn.mockRestore();
            }
        });

        it('⛔ stops and destroys the connection when the rollback fails too', async () => {
            const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
            const { pool, sent, release } = sweepPool([makeJob('a'), makeJob('b')], {
                onWrite: refusal,
                rollbackFails: true,
            });

            try {
                const failure = await failureOf(runPublicVersionSweep(deps(pool)));

                expect(failure).toMatchObject({ failed: 1, kinds: { '23514 some_check': 1 } });
                expect(sent.filter((statement) => statement === 'BEGIN')).toHaveLength(1);
                expect(release).toHaveBeenCalledWith(true);
                expect(inspect(failure, { depth: null, showHidden: true })).not.toContain(PLANTED);
            } finally {
                warn.mockRestore();
            }
        });
    });
});
