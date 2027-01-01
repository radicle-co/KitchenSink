import { stepDigestsOf } from '@kitchensink/cooking-core';
import type { ActiveTimer, EndedAwayTimer, PausedTimer, RingingTimer, RunningTimer } from '@kitchensink/cooking-core';

export const NOW = 10_000_000;

export const STEPS = [
    { stepNumber: 1, instruction: 'Bring the water to the boil for 5 min.', timerSeconds: 300 },
    {
        stepNumber: 2,
        instruction: 'Roast for 35 to 40 min, until the juices run clear.',
        timerSeconds: 2100,
    },
    { stepNumber: 3, instruction: 'Soften the garlic in the olive oil over a low heat for 5 min.', timerSeconds: 300 },
];

function baseOf(overrides: Partial<ActiveTimer>) {
    const stepIndex = overrides.stepIndex ?? 0;

    return {
        id: 't1',
        run: 1,
        recipeId: 'r1',
        stepIndex,
        stepDigest: stepDigestsOf(STEPS)[stepIndex] ?? '',
        ordinal: 1,
        label: undefined,
        origin: { kind: 'offer', lineIndex: 0 } as const,
        durationMs: 600_000,
        ...overrides,
    };
}

export const makeRunning = (overrides: Partial<RunningTimer> = {}): RunningTimer => ({
    ...baseOf(overrides),
    kind: 'running',
    endsAt: overrides.endsAt ?? NOW + 192_000,
});

export const makePaused = (overrides: Partial<PausedTimer> = {}): PausedTimer => ({
    ...baseOf(overrides),
    kind: 'paused',
    remainingMs: overrides.remainingMs ?? 192_000,
    pausedAt: overrides.pausedAt ?? NOW - 1000,
});

export const makeRinging = (overrides: Partial<RingingTimer> = {}): RingingTimer => ({
    ...baseOf(overrides),
    kind: 'ringing',
    endedAt: overrides.endedAt ?? NOW - 1000,
});

export const makeEndedAway = (overrides: Partial<EndedAwayTimer> = {}): EndedAwayTimer => ({
    ...baseOf(overrides),
    kind: 'endedAway',
    endedAt: overrides.endedAt ?? NOW - 120_000,
});
