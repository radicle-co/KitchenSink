import type { CookingEntry, KeptTimer } from '@commise/features-recipes/session';

/** One base instant every Home case counts from. */
export const T0 = Date.parse('2026-06-01T12:00:00.000Z');
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const iso = (ms: number): string => new Date(ms).toISOString();

export const makeCookingEntry = (over: Partial<CookingEntry> = {}): CookingEntry => ({
    kind: 'cooking',
    step: { index: 1, digest: 's1:0000000d' },
    marks: [],
    lineTicks: [],
    ticks: [],
    lastTouch: iso(T0),
    ...over,
});

type RunningKeptTimer = Extract<KeptTimer, { state: 'running' }>;

/** The fields every state of a kept timer shares. */
const timerBase = (n: number, recipeId: string) => ({
    id: `01890a5d-ac96-774b-8cb9-b22e1d4a${String(n).padStart(4, '0')}`,
    recipeId,
    stepIndex: 1,
    stepDigest: 's1:0000000d',
    ordinal: n,
    run: 1,
    durationMs: HOUR,
    origin: { kind: 'added' } as const,
});

export const makeRunning = (n: number, endsAt: number, recipeId = 'r1'): RunningKeptTimer => ({
    ...timerBase(n, recipeId),
    state: 'running',
    endsAt: iso(endsAt),
});

export const makePausedTimer = (n: number, remainingMs: number, recipeId = 'r1'): KeptTimer => ({
    ...timerBase(n, recipeId),
    state: 'paused',
    remainingMs,
    pausedAt: iso(T0),
});

export const makeRinging = (n: number, endedAt: number, recipeId = 'r1'): KeptTimer => ({
    ...timerBase(n, recipeId),
    state: 'ringing',
    endedAt: iso(endedAt),
});
