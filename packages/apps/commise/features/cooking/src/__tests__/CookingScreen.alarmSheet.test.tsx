/**
 * The web alarm with two timers ringing. Real store, real provider. Mutation lens:
 * a close rule that runs, and moves focus, while another timer still rings fails a row here.
 */
import { stepDigestsOf, type RingingTimer } from '@kitchensink/cooking-core';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { CookingScreen } from '../CookingScreen.js';
import { createTimerStore } from '../timer/timerStore.js';

const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
];
const DIGESTS = stepDigestsOf(STEPS);

const ringing = (id: string, endedAt: number): RingingTimer => ({
    kind: 'ringing',
    id,
    run: 1,
    recipeId: 'r1',
    stepIndex: 1,
    stepDigest: DIGESTS[1] ?? '',
    ordinal: 1,
    label: undefined,
    origin: { kind: 'added' },
    durationMs: 60_000,
    endedAt,
});

function mount(...timers: RingingTimer[]): void {
    const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: undefined }));

    render(
        <CookingScreen
            read={{
                kind: 'ready',
                viewerIsOwner: true,
                recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
            }}
            recipeId="r1"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />,
        { wrapper: Wrapper },
    );
}

afterEach(cleanup);

describe('CookingScreen: two timers ringing', () => {
    it('keeps focus on Stop alarm when the first is stopped, and the dialog stays up', async () => {
        mount(ringing('a', 1), ringing('b', 2));

        const stop = await screen.findByRole('button', { name: /^Stop alarm/u });

        fireEvent.click(stop);

        const next = screen.getByRole('button', { name: /^Stop alarm/u });

        expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
        expect(document.activeElement).toBe(next);
    });
});
