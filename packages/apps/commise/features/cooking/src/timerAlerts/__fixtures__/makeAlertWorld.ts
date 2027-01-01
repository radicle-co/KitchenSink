import type { KeptSnapshot } from '@commise/features-recipes/session';
import type { TimerLabel } from '@kitchensink/cooking-core';
import { vi } from 'vitest';

import { cookingMessages } from '../../messages.js';
import type { AlertPermission } from '../alertPhone.js';
import { createTimerAlerts } from '../createTimerAlerts.js';
import { ID } from './makeAlertTimer.js';
import type { AlertRecipe } from '../alertWords.js';
import { makeFakeAlertPhone } from './makeFakeAlertPhone.js';

export { ID };

type KeptTimer = Extract<KeptSnapshot, { status: 'ready' }>['doc']['timers'][number];

export const START = Date.parse('2026-01-01T12:00:00.000Z');
export const END = START + 60_000;

const shared = {
    id: ID,
    run: 1,
    recipeId: 'recipe-1',
    stepIndex: 1,
    stepDigest: 'digest',
    ordinal: 1,
    durationMs: 60_000,
    origin: { kind: 'added' as const },
};
const iso = (ms: number): string => new Date(ms).toISOString();
export const running = (endsAt = END, run = 1): KeptTimer => ({
    ...shared,
    run,
    state: 'running',
    endsAt: iso(endsAt),
});
export const paused: KeptTimer = { ...shared, state: 'paused', remainingMs: 30_000, pausedAt: iso(START) };
export const ringing: KeptTimer = { ...shared, state: 'ringing', endedAt: iso(END) };
export const endedAway: KeptTimer = { ...shared, state: 'endedAway', endedAt: iso(END) };

/** Every answer of the fake phone has arrived. */
export const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

export function setup({
    permission = 'on',
    timers = [running()],
    loaded = true,
}: {
    readonly permission?: AlertPermission;
    readonly timers?: KeptTimer[];
    /** `false`: the record is still loading, as at the start of the app. */
    readonly loaded?: boolean;
} = {}) {
    const fake = makeFakeAlertPhone(permission);
    let clock = START;
    let appState = 'active';
    let snapshot: KeptSnapshot = { status: 'loading' };
    const appListeners = new Set<(state: string) => void>();
    const keptListeners = new Set<() => void>();
    const report = vi.fn();
    const alerts = createTimerAlerts({
        phone: fake.phone,
        kept: {
            getSnapshot: () => snapshot,
            subscribe: (listener) => (keptListeners.add(listener), () => keptListeners.delete(listener)),
        },
        appState: {
            current: () => appState,
            subscribe: (listener) => (appListeners.add(listener), () => appListeners.delete(listener)),
        },
        now: () => clock,
        report,
    });

    const tell = (next: KeptSnapshot): void => {
        snapshot = next;
        keptListeners.forEach((listener) => {
            listener();
        });
    };

    const record = (...next: KeptTimer[]): void => {
        tell({ status: 'ready', doc: { v: 2, rev: 1, entries: {}, timers: next } });
    };

    function mount() {
        const ended = new Set<(event: { id: string; run: number }) => void>();
        const session = {
            onEnded: (listener: (event: { id: string; run: number }) => void) => (
                ended.add(listener),
                () => ended.delete(listener)
            ),
            labelOf: (): TimerLabel | undefined => undefined,
            recipeOf: vi.fn<(recipeId: string) => AlertRecipe | undefined>(() => undefined),
            copy: () => cookingMessages.en,
            alerted: vi.fn(),
            alertMissed: vi.fn(),
        };
        const unmount = alerts.connect(session);

        return {
            session,
            unmount,
            end: (run = 1) => {
                ended.forEach((listener) => {
                    listener({ id: ID, run });
                });
            },
        };
    }

    const tree = mount();

    if (loaded) {
        record(...timers);
    }

    return {
        ...tree,
        alerts,
        fake,
        report,
        mount,
        record,
        tell,
        at: (ms: number) => (clock = ms),
        to: (state: string) => {
            appState = state;
            appListeners.forEach((listener) => {
                listener(state);
            });
        },
    };
}

/** A running timer with its alert set, and Commise left 10 s after Start. */
export async function away(options: Parameters<typeof setup>[0] = {}) {
    const world = setup(options);

    await settled();
    world.at(START + 10_000);
    world.to('background');
    await settled();

    return world;
}

/** The timer ends while away, then the cook comes back by the icon. */
export async function endAndReturn(world: Awaited<ReturnType<typeof away>>, returnAt = END + 180_000) {
    world.at(END);
    world.end();
    world.record(ringing);
    world.at(returnAt);
    world.to('active');
    await settled();
}
