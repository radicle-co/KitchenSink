/**
 * @module The cases of `useEndSession`, run by the web and the native suite over the real kept store, the real snackbar
 * host of the platform and an in-memory port.
 */
import { SnackbarHost } from '@commise/ui/snackbar';
import { TIMER_LIMIT } from '@kitchensink/cooking-core';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState, type FC, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KeptSessionContext, useKeptSession } from '../kept/KeptSessionContext.js';
import { keptKeyFor, parseKeptDocument, serializeKeptDocument, type KeptDocument } from '../kept/keptRecord.js';
import { createKeptSessionStore, type KeptSessionStore } from '../kept/keptSessionStore.js';
import { makeFakeLocks, makeFakePort } from '../kept/__fixtures__/fakeKeptPort.js';
import {
    makeCooking,
    makeDoc,
    makeEnded,
    makePaused,
    makeTimer,
    T0,
    timerId,
} from '../kept/__fixtures__/keptFixtures.js';
import { useEndSession } from '../useEndSession.js';

const KEY = keptKeyFor('cook');
const LIMIT_LINE = 'Only one timer can run at a time. Stop it, then tap Undo.';

interface HostProps {
    readonly onUndoPress: (recipeId: string) => void;
    /** Takes what `end` answered. */
    readonly onEnded: (gone: boolean) => void;
}

const Holder: FC<HostProps> = ({ onUndoPress, onEnded }) => {
    const { end, endLabelOf, shortEndOf, undone } = useEndSession(onUndoPress);
    const { doc } = useKeptSession();

    return (
        <>
            {/* The card: it is gone once the session is. */}
            {doc?.entries['r1'] === undefined ? null : (
                <button
                    type="button"
                    onClick={() => {
                        void end('r1').then(onEnded);
                    }}
                >
                    {endLabelOf('r1')}
                </button>
            )}
            <p>{`${shortEndOf('r1').label}|${shortEndOf('r1').accessibilityLabel}`}</p>
            <p>{`last: ${shortEndOf('r1').lastLabel}`}</p>
            <output>
                {undone === undefined
                    ? 'nothing undone'
                    : [undone.recipeId, undone.result, undone.occurrence, undone.announcement].join('|')}
            </output>
        </>
    );
};

/** The surface that holds the hook can leave the page while its snackbar is up. */
const Page: FC<HostProps> = ({ onUndoPress, onEnded }) => {
    const [here, setHere] = useState(true);

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setHere(false);
                }}
            >
                leave
            </button>
            {here ? <Holder onUndoPress={onUndoPress} onEnded={onEnded} /> : null}
        </>
    );
};

const advance = (ms: number): Promise<void> =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });

const press = async (name: string): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name }));
    await advance(0);
};

const DOC = makeDoc({ entries: { r1: makeCooking() }, timers: [makeTimer()] });

/** Locks that start their work only after the gate opens. */
const heldBehind =
    (gate: () => Promise<void>, locks: ReturnType<typeof makeFakeLocks>): ExclusiveOf =>
    () =>
    (name, work) =>
        gate().then(() => locks(name, work));

type ExclusiveOf = Parameters<typeof createKeptSessionStore>[0]['exclusiveOf'];

/** Registers the cases. The native suite's `render` brings the theme its snackbar reads. */
export function describeEndSession(platform: string, render: (ui: ReactElement) => unknown): void {
    describe(`useEndSession (${platform})`, () => {
        const onUndoPress = vi.fn<(recipeId: string) => void>();
        const onEnded = vi.fn<(gone: boolean) => void>();
        let fake: ReturnType<typeof makeFakePort>;
        let kept: KeptSessionStore;
        /** Holds every write back until it resolves. */
        let gate: Promise<void>;

        const stored = (): string | undefined => fake.data.get(KEY);

        /** The sessions and timers on the device, without `rev`, which every write raises. */
        const storedSession = (): string => {
            const parsed = parseKeptDocument(stored() ?? null);

            return parsed.kind === 'ok' ? JSON.stringify([parsed.doc.entries, parsed.doc.timers]) : parsed.kind;
        };

        const mount = async (doc: KeptDocument = DOC): Promise<void> => {
            fake = makeFakePort({ [KEY]: serializeKeptDocument(doc) });

            const locks = makeFakeLocks();

            kept = createKeptSessionStore({
                port: fake.port,
                exclusiveOf: heldBehind(() => gate, locks),
                now: () => new Date().toISOString(),
                report: vi.fn(),
                warn: vi.fn(),
            });
            await kept.scope('cook');
            render(
                <KeptSessionContext value={kept}>
                    <SnackbarHost>
                        <Page onUndoPress={onUndoPress} onEnded={onEnded} />
                    </SnackbarHost>
                </KeptSessionContext>,
            );
        };

        const startOtherTimer = (): Promise<void> =>
            act(async () => {
                await kept.dispatch({
                    type: 'timer',
                    undo: [],
                    command: {
                        kind: 'start',
                        id: timerId(2),
                        recipeId: 'r2',
                        stepIndex: 0,
                        stepDigest: 's1:00000001',
                        durationMs: 60_000_000,
                        label: undefined,
                        origin: { kind: 'added' },
                        limit: TIMER_LIMIT,
                        nowMs: Date.now(),
                    },
                });
            });

        const cancelOtherTimer = (): Promise<void> =>
            act(async () => {
                await kept.dispatch({
                    type: 'timer',
                    undo: [],
                    command: { kind: 'cancel', id: timerId(2), run: 1, nowMs: Date.now() },
                });
            });

        beforeEach(() => {
            vi.useFakeTimers();
            vi.setSystemTime(T0);
            gate = Promise.resolve();
            onUndoPress.mockReset();
            onEnded.mockReset();
        });

        afterEach(() => {
            cleanup();
            vi.useRealTimers();
        });

        it.each([
            ['no timer', [], 'End this session'],
            ['a running timer', [makeTimer()], 'End this session and its timer'],
            ['a paused timer', [makePaused()], 'End this session and its timer'],
            ['a done timer', [makeEnded('endedAway')], 'End this session and its timer'],
            [
                'two timers',
                [makeTimer(), makePaused({ id: timerId(3), ordinal: 2 })],
                'End this session and its 2 timers',
            ],
            ["another recipe's timer", [makeTimer({ recipeId: 'r2' })], 'End this session'],
        ])('names what End removes with %s', async (_case, timers, label) => {
            await mount(makeDoc({ entries: { r1: makeCooking() }, timers }));

            expect(screen.getByRole('button', { name: label })).toBeDefined();
        });

        it.each([
            ['no timer', [], 'End session|End session'],
            ['one timer', [makeTimer()], 'End session|End session and its timer'],
            [
                'two timers',
                [makeTimer(), makePaused({ id: timerId(3), ordinal: 2 })],
                'End session|End session and its 2 timers',
            ],
        ])(
            'has short words for a narrow control, spoken with what they show, with %s',
            async (_case, timers, words) => {
                await mount(makeDoc({ entries: { r1: makeCooking() }, timers }));

                expect(screen.getByText(words)).toBeDefined();
                expect(screen.getByText('last: End')).toBeDefined();
            },
        );

        it('removes the session and its timer, and Undo brings both back byte-identical', async () => {
            await mount();
            const before = storedSession();

            await press('End this session and its timer');

            expect(storedSession()).toBe(JSON.stringify([{}, []]));
            expect(screen.queryByRole('button', { name: 'End this session and its timer' })).toBeNull();
            expect(screen.getByText('Cooking session ended')).toBeDefined();
            expect(screen.getByText('nothing undone')).toBeDefined();
            expect(onEnded).toHaveBeenCalledExactlyOnceWith(true);

            await press('Undo');

            expect(storedSession()).toBe(before);
            expect(screen.getByText('r1|restored|1|')).toBeDefined();
        });

        it('counts each Undo, so a second equal result is a new event', async () => {
            await mount();

            await press('End this session and its timer');
            await press('Undo');
            await press('End this session and its timer');
            await press('Undo');

            expect(screen.getByText('r1|restored|2|')).toBeDefined();
        });

        it('says nothing and writes nothing for an Undo pressed after sign-out', async () => {
            await mount();
            await press('End this session and its timer');
            await act(() => kept.scope(null));

            await press('Undo');

            expect(stored()).toBeUndefined();
            expect(screen.getByText('nothing undone')).toBeDefined();
        });

        it('still undoes after the surface that held it has gone', async () => {
            await mount();
            const before = storedSession();

            await press('End this session and its timer');
            await press('leave');
            await press('Undo');

            expect(storedSession()).toBe(before);
        });

        it('offers a refused Undo again for the whole time, and restores once the other timer is gone', async () => {
            await mount();
            const before = storedSession();

            await press('End this session and its timer');
            await startOtherTimer();
            await advance(5000);
            const refusedOver = stored();

            await press('Undo');

            expect(stored()).toBe(refusedOver);
            expect(screen.getByText(LIMIT_LINE)).toBeDefined();
            expect(screen.getByText('nothing undone')).toBeDefined();

            await advance(5900);
            await cancelOtherTimer();
            await press('Undo');

            expect(storedSession()).toBe(before);
            expect(onUndoPress).toHaveBeenCalledTimes(2);
        });

        it('takes the refused Undo away when its time is over', async () => {
            await mount();
            await press('End this session and its timer');
            await startOtherTimer();
            await advance(5000);
            await press('Undo');
            await advance(5900);

            expect(screen.getByRole('button', { name: 'Undo' })).toBeDefined();

            await advance(100);

            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
        });

        it('writes nothing over a newer session, and reports it for the live region only', async () => {
            await mount();
            await press('End this session and its timer');
            await act(async () => {
                await kept.dispatch({
                    type: 'startSession',
                    recipeId: 'r1',
                    step: { index: 0, digest: 's1:00000001' },
                });
            });
            const newer = stored();

            await press('Undo');

            expect(stored()).toBe(newer);
            expect(
                screen.getByText('r1|skipped|1|You are already cooking this recipe, so nothing was undone.'),
            ).toBeDefined();
            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
            expect(screen.queryByText('Cooking session ended')).toBeNull();
            // No message shows it: the host's live region is the only place.
            expect(screen.queryByText('You are already cooking this recipe, so nothing was undone.')).toBeNull();
        });

        it('reports a newer session of another tab that this store has not heard of', async () => {
            await mount();
            await press('End this session and its timer');
            fake.data.set(KEY, serializeKeptDocument(makeDoc({ rev: 9, entries: { r1: makeCooking() } })));
            const newer = stored();

            await press('Undo');

            expect(stored()).toBe(newer);
            expect(
                screen.getByText('r1|skipped|1|You are already cooking this recipe, so nothing was undone.'),
            ).toBeDefined();
        });

        it('offers no Undo for a dish another tab already ended', async () => {
            await mount();
            // Not announced to this store, so it still holds the session at the press.
            fake.data.set(KEY, serializeKeptDocument(makeDoc({ rev: 2 })));

            await press('End this session and its timer');

            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
            expect(screen.queryByText('Cooking session ended')).toBeNull();
            expect(screen.queryByRole('button', { name: 'End this session and its timer' })).toBeNull();
            expect(onEnded).toHaveBeenCalledExactlyOnceWith(true);
        });

        it('answers false while the session is still there', async () => {
            await mount();
            const held = stored();
            vi.spyOn(kept, 'dispatch').mockResolvedValueOnce({ kind: 'unchanged' });

            await press('End this session and its timer');

            expect(onEnded).toHaveBeenCalledExactlyOnceWith(false);
            expect(stored()).toBe(held);
            expect(screen.getByRole('button', { name: 'End this session and its timer' })).toBeDefined();
            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
        });

        it('brings back what the device held at End, also what this store had not heard of', async () => {
            await mount();
            const step = { index: 5, digest: 's1:00000005' };
            fake.data.set(
                KEY,
                serializeKeptDocument(
                    makeDoc({ rev: 9, entries: { r1: makeCooking({ step }) }, timers: [makePaused()] }),
                ),
            );
            const held = storedSession();

            await press('End this session and its timer');
            await press('Undo');

            expect(storedSession()).toBe(held);
        });

        it('leaves a dish another tab finished as it is, timers and all', async () => {
            await mount();
            fake.data.set(KEY, serializeKeptDocument(makeDoc({ rev: 9, timers: [makeTimer()] })));
            const held = stored();

            await press('End this session and its timer');

            expect(stored()).toBe(held);
            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
            expect(onEnded).toHaveBeenCalledExactlyOnceWith(true);
        });

        it('runs the press callback inside the press on Undo, and at no other time', async () => {
            await mount();
            await press('End this session and its timer');

            expect(onUndoPress).not.toHaveBeenCalled();

            gate = new Promise(() => undefined);
            fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

            expect(onUndoPress).toHaveBeenCalledExactlyOnceWith('r1');
        });

        it('does not run the press callback when the snackbar ends by itself', async () => {
            await mount();
            await press('End this session and its timer');
            await advance(6000);

            expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
            expect(onUndoPress).not.toHaveBeenCalled();
        });
    });
}
