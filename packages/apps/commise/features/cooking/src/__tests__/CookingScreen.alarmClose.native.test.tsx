/**
 * Where the phone's reading cursor goes once the alarm has closed with no sheet open: Stop alarm follows the dock's
 * after-row-gone rule, + time gives the timer's own Pause, and nothing moves while another timer still rings (the same
 * dialog stays up on the same Stop control). Real store, real provider; only the screen-reader focus event is doubled.
 * Mutation lens: swapping the two outcomes, deleting either branch, and running the rule when another timer follows
 * each fail a row here.
 */
import { stepDigestsOf, type RingingTimer } from '@kitchensink/cooking-core';
import { render } from '@commise/ui/testing/tamagui';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { CookingScreen } from '../CookingScreen.native.js';
import { createTimerStore } from '../timer/timerStore.js';

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() } };
});

const MINUTE = 60_000;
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
    durationMs: MINUTE,
    endedAt,
});

/** The cooking screen with these timers already ringing. */
async function mountRinging(...timers: RingingTimer[]): Promise<void> {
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
    await settle();
    await settle();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
}

const button = (name: RegExp) => screen.getByRole('button', { name });
const lastTarget = () => vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.lastCall?.[0];

beforeEach(() => {
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

afterEach(cleanup);

describe('CookingScreen (native): the cursor after the alarm closes, no sheet open', () => {
    it('moves the cursor to the forward control after Stop alarm takes the timer away', async () => {
        await mountRinging(ringing('a', 1));

        await settle(() => fireEvent.click(button(/^Stop alarm/)));

        expect(lastTarget()).toBe(button(/^Next/));
    });

    it("moves the cursor to the timer's own Pause after + time", async () => {
        await mountRinging(ringing('a', 1));

        await settle(() => fireEvent.click(button(/^\+ 5 min/)));

        expect(lastTarget()).toBe(button(/^Pause /));
    });

    it('while a second timer still rings, the dialog stays up and the cursor goes to its words, never behind it', async () => {
        await mountRinging(ringing('a', 1), ringing('b', 2));

        await settle(() => fireEvent.click(button(/^Stop alarm/)));

        expect(button(/^Stop alarm/)).toBeTruthy();
        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent)).toHaveBeenCalledTimes(1);
        expect(lastTarget()).toBe(screen.getByLabelText(/Step.2: Roast/u));
    });

    it('moves the cursor once the last ringing timer is stopped', async () => {
        await mountRinging(ringing('a', 1), ringing('b', 2));

        await settle(() => fireEvent.click(button(/^Stop alarm/)));
        await settle(() => fireEvent.click(button(/^Stop alarm/)));

        expect(lastTarget()).toBe(button(/^Next/));
    });
});
