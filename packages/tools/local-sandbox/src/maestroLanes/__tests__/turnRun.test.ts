import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { appendLedger } from '@kitchensink/e2e-plan/appendLedger';
import { parseLedger, type LedgerEvent } from '@kitchensink/e2e-plan/runLedger';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeFakeAdapter } from '../__fixtures__/fakeAdapter.js';
import type { LanePlatform } from '../laneTypes.js';
import { LockWaitAbortedError } from '../lockWaitAbortedError.js';
import { RoomWaitAbortedError } from '../roomWaitAbortedError.js';
import { createRunRecorder } from '../runRecorder.js';
import { slotPlanOf, type SlotPlan } from '../slotPlan.js';
import { runTurns, turnDeps, type TurnRun } from '../turnRun.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const TWO_TURNS = [['android'], ['ios']] as const;

const run = (over: Partial<TurnRun> = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'turnRun-'));
    const file = path.join(dir, 'h.door.jsonl');
    const report = vi.fn(() => Promise.resolve());
    const log = vi.fn();

    dirs.push(dir);

    const input: TurnRun = {
        turns: TWO_TURNS,
        recorderFor: () =>
            createRunRecorder({
                append: (event) => {
                    appendLedger(file, event);
                },
                now: () => '2026-12-25T10:00:00.000Z',
                runId: 'r-1',
                host: 'h',
                head: 'a'.repeat(40),
                runKind: 'tier',
                baseOf: () => ({ kind: 'none', reason: 'why' }),
                reasonsOf: () => [],
                detailOf: () => undefined,
            }),
        runTurn: (platforms, record) => {
            record.start(platforms.map((platform: LanePlatform) => ({ platform, flows: ['a'], laneDirs: [] })));
            record.end(
                platforms.map((platform: LanePlatform) => ({ platform, flow: 'a', outcome: 'passed' })),
                new Set(platforms),
            );

            return Promise.resolve(0);
        },
        aborted: () => false,
        signalCode: () => 0,
        report,
        log,
        ...over,
    };
    const ends = (): string[] =>
        parseLedger(readFileSync(file, 'utf8')).events.flatMap((event: LedgerEvent) =>
            event.ev === 'end' ? [event.runId] : [],
        );

    return { input, ends, report, log };
};

describe('runTurns', () => {
    it('gives each turn its own recorder, so each platform ends once', async () => {
        // mutant: one recorder for every turn, which ends Android again in the iOS turn
        const given = run();

        expect(await runTurns(given.input)).toBe(0);
        expect(given.ends()).toEqual(['r-1.android', 'r-1.ios']);
        expect(given.report).toHaveBeenCalledTimes(1);
    });

    it('exits with the worst code of the turns', async () => {
        const codes = [3, 1];

        expect(await runTurns(run({ runTurn: () => Promise.resolve(codes.shift() ?? 0) }).input)).toBe(3);
    });

    it('starts no further turn after a stop, and still reports', async () => {
        const runTurn = vi.fn(() => Promise.resolve(130));
        const given = run({ runTurn, aborted: () => true });

        expect(await runTurns(given.input)).toBe(130);
        expect(runTurn).toHaveBeenCalledTimes(1);
        expect(given.report).toHaveBeenCalledTimes(1);
    });

    it('reports when a turn throws, and lets the error through', async () => {
        const given = run({ runTurn: () => Promise.reject(new Error('boom')) });

        await expect(runTurns(given.input)).rejects.toThrow('boom');
        expect(given.report).toHaveBeenCalledTimes(1);
    });

    it('exits with the signal’s code when a signal ended a wait', async () => {
        for (const error of [new LockWaitAbortedError('/state/maestroLanes.lock'), new RoomWaitAbortedError()]) {
            const given = run({ runTurn: () => Promise.reject(error), signalCode: () => 143 });

            expect(await runTurns(given.input)).toBe(143);
        }
    });

    it('lets a cleanup failure through after a signal', async () => {
        // mutant: every error under a signal read as the signal's exit
        const given = run({
            runTurn: () => Promise.reject(new Error('could not delete the run user')),
            signalCode: () => 130,
        });

        await expect(runTurns(given.input)).rejects.toThrow('could not delete the run user');
    });

    it('keeps the run’s exit code when the report fails', async () => {
        const given = run({ report: () => Promise.reject(new Error('git gone')) });

        expect(await runTurns(given.input)).toBe(0);
        expect(given.log).toHaveBeenCalledWith('the run report was not printed: git gone');
    });
});

describe('turnDeps — what one turn takes from its slot', () => {
    /** Fakes that keep what each part was handed. */
    const built = (platforms: readonly LanePlatform[]) => {
        const root = mkdtempSync(path.join(tmpdir(), 'turnDeps-'));
        const slots: SlotPlan[] = [];
        const logs: string[] = [];
        const deps = turnDeps(root, platforms, {
            adapterFor: (platform, slot) => {
                slots.push(slot);

                return makeFakeAdapter([], platform);
            },
            startServices: (serviceLog) => {
                logs.push(serviceLog('parseWorker'));

                return Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() });
            },
            admit: (slot) => {
                slots.push(slot);

                return Promise.resolve({ kind: 'go' });
            },
        });

        return { root, slots, logs, deps };
    };

    it.each([
        [['android'], 'android', 'localMaestro.s2'],
        [['ios'], 'ios', 'localMaestro'],
        [['android', 'ios'], 'ios', 'localMaestro'],
    ] as const)('hands the turn %j the slot %s everywhere', async (platforms, slot, folder) => {
        const { root, slots, logs, deps } = built(platforms);

        deps.adapterFor('ios');
        await deps.startServices();
        await deps.admit?.();

        expect(deps.stateDir).toBe(path.join(root, folder));
        expect(slots).toEqual([slotPlanOf(slot), slotPlanOf(slot)]);
        expect(logs).toEqual([path.join(root, folder, 'service.parseWorker.log')]);
        // It holds lane fixtures, so it is the owner's only.
        expect(statSync(deps.stateDir).mode & 0o777).toBe(0o700);
        rmSync(root, { recursive: true, force: true });
    });
});
