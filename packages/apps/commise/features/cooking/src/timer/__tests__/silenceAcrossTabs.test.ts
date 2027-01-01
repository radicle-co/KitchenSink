/**
 * A ring the cook silenced in one tab is over in every tab, and a reload does not start it again (ADR-0094 section 7).
 * Two timer stores over one port are two tabs.
 */
import { createKeptSessionStore, type KeptSessionPort } from '@commise/features-recipes/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTimerStore } from '../timerStore.js';

const MINUTE = 60_000;

beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-31T10:00:00.000Z') });
});

afterEach(() => {
    vi.useRealTimers();
});

/** One browser: shared storage whose writes the other tabs hear, and the open tabs counted. */
function makeBrowser() {
    const data = new Map<string, string>();
    const listeners = new Set<() => void>();
    let open = 0;
    // One lock for all the tabs, one section at a time, as Web Locks gives.
    let turn: Promise<unknown> = Promise.resolve();
    const port: KeptSessionPort = {
        read: (key) => Promise.resolve(data.get(key) ?? null),
        write: (key, value) => {
            data.set(key, value);
            listeners.forEach((listener) => {
                listener();
            });

            return Promise.resolve({ ok: true });
        },
        remove: (key) => {
            data.delete(key);

            return Promise.resolve();
        },
        keys: (prefix) => Promise.resolve([...data.keys()].filter((key) => key.startsWith(prefix))),
        subscribeExternal: (onChange) => {
            listeners.add(onChange);

            return () => listeners.delete(onChange);
        },
        joinPresence: () => {
            const heldElsewhere = open > 0;
            open += 1;

            return Promise.resolve({ heldElsewhere, leave: () => (open -= 1) });
        },
    };

    const tab = async () => {
        const kept = createKeptSessionStore({
            port,
            exclusiveOf: () => (_name, work) => {
                const run = turn.then(work);
                turn = run.catch(() => undefined);

                return run;
            },
            now: () => new Date(Date.now()).toISOString(),
            report: vi.fn(),
            warn: vi.fn(),
        });
        const timers = createTimerStore(undefined, kept);
        const ended = vi.fn();

        timers.onEnded(ended);
        timers.connect();
        await kept.scope('A');
        await vi.advanceTimersByTimeAsync(0);

        return { timers, ended };
    };

    return { tab };
}

const kindsOf = (tab: { readonly timers: ReturnType<typeof createTimerStore> }) =>
    tab.timers.getSnapshot().timers.map((timer) => timer.kind);

describe('silence across tabs', () => {
    it('ends the ring in both tabs, and a tab that loads afterwards does not ring', async () => {
        const browser = makeBrowser();
        const first = await browser.tab();
        const second = await browser.tab();
        const id = first.timers.start({
            recipeId: 'roast',
            stepIndex: 0,
            stepDigest: 's1:0000000d',
            origin: { kind: 'added' },
            label: undefined,
            durationMs: MINUTE,
        });
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect([kindsOf(first), kindsOf(second)]).toEqual([['ringing'], ['ringing']]);

        first.timers.command({ kind: 'silence', id: id ?? '', run: 1 });
        await vi.advanceTimersByTimeAsync(0);

        expect([kindsOf(first), kindsOf(second)]).toEqual([['endedAway'], ['endedAway']]);
        // The other tab has nothing to undo, so it shows no snackbar.
        expect(second.timers.getSnapshot().undo).toEqual([]);
        const reloaded = await browser.tab();
        expect(kindsOf(reloaded)).toEqual(['endedAway']);
        expect(reloaded.ended).not.toHaveBeenCalled();
    });

    /** Two tabs, both ringing the same one-minute timer. */
    async function twoRinging() {
        const browser = makeBrowser();
        const first = await browser.tab();
        const second = await browser.tab();
        const id =
            first.timers.start({
                recipeId: 'roast',
                stepIndex: 0,
                stepDigest: 's1:0000000d',
                origin: { kind: 'added' },
                label: undefined,
                durationMs: MINUTE,
            }) ?? '';
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect([kindsOf(first), kindsOf(second)]).toEqual([['ringing'], ['ringing']]);

        return { first, second, id };
    }

    it.each([
        ['Stop first', ['stop', 'addTime'], []],
        ['+ 5 min first', ['addTime', 'stop'], ['running']],
    ] as const)('applies only the first of Stop and + 5 min: %s (mutant: both apply)', async (_name, order, left) => {
        const { first, second, id } = await twoRinging();
        const press = { stop: { kind: 'stop' }, addTime: { kind: 'addTime', addMs: 5 * MINUTE } } as const;

        // One press in each tab, before either has heard of the other's.
        first.timers.command({ ...press[order[0]], id, run: 1 });
        second.timers.command({ ...press[order[1]], id, run: 1 });
        await vi.advanceTimersByTimeAsync(0);

        expect([kindsOf(first), kindsOf(second)]).toEqual([left, left]);
    });

    it.each(['first', 'second'] as const)('re-times both tabs when + 5 min is pressed in the %s', async (which) => {
        const tabs = await twoRinging();

        tabs[which].timers.command({ kind: 'addTime', id: tabs.id, run: 1, addMs: 5 * MINUTE });
        await vi.advanceTimersByTimeAsync(0);

        expect([kindsOf(tabs.first), kindsOf(tabs.second)]).toEqual([['running'], ['running']]);
    });
});
