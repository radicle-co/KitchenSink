import { LocaleProvider } from '@commise/i18n/react';
import { KeptSessionContext, type KeptSessionStore } from '@commise/features-recipes/session';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from '../../src/cookingFocusIds.js';
import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { settle } from '../../src/__fixtures__/settleKept.js';
import { NULL_COOKING_HINT } from '../../src/timerSection/hintContext.js';
import { TIMER_FINISH_FOCUS_ID } from '../../src/timerSection/timerFocusIds.js';
import { DONE_SETTLE_MS } from '../../src/doneSettle.js';
import { NULL_ALARM_SOUND, useAlarmSound, type AlarmSound } from '../../src/timer/alarmSound.js';
import { TimerProvider } from '../../src/timer/TimerProvider.js';
import { useCookingSectionScreen } from '../../src/useCookingSectionScreen.js';
import { useCookingSessionScreen } from '../../src/useCookingSessionScreen.js';

/**
 * The focus and the sound of the session screen, over the real timer provider, focus-request store and session: where
 * the focus goes as the cook moves, and the one alarm sound the app root injects. Mutation lens: a request on opening
 * would steal the focus, and a screen that built its own sound would hand the second visit a different object.
 */
const RECIPE = makeCookingRecipe({
    id: 'rec_1',
    steps: [
        { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
        { stepNumber: 2, instruction: 'Serve.' },
    ],
});

let kept: KeptSessionStore;

beforeEach(() => {
    kept = makeKeptStore().kept;
    void kept.scope('user_1');
});

afterEach(() => {
    cleanup();
});

const providers =
    (sound: AlarmSound) =>
    ({ children }: { readonly children: ReactNode }) => (
        <LocaleProvider locale="en">
            <KeptSessionContext value={kept}>
                <TimerProvider subject="user_1" kept={kept} sound={sound} hint={NULL_COOKING_HINT}>
                    <SnackbarHost>{children}</SnackbarHost>
                </TimerProvider>
            </KeptSessionContext>
        </LocaleProvider>
    );

/** The session screen, as both platforms make it. */
function useScreen() {
    const model = useCookingSessionScreen({ recipe: RECIPE, onLeave: () => undefined });

    return { model, screen: useCookingSectionScreen(RECIPE, model) };
}

const mount = async () => {
    const view = renderHook(useScreen, { wrapper: providers(NULL_ALARM_SOUND) });
    await settle();

    return view;
};

type Mounted = Awaited<ReturnType<typeof mount>>;

const asked = ({ result }: Mounted, id: string) => result.current.screen.focusStore.isPending(id);

describe('where the focus goes on the session screen', () => {
    it('asks for no focus when cooking opens', async () => {
        const view = await mount();

        expect(asked(view, COOKING_STEP_FOCUS_ID)).toBe(false);
        expect(asked(view, COOKING_DONE_TITLE_FOCUS_ID)).toBe(false);
    });

    it('asks for the step’s words after a move', async () => {
        const view = await mount();

        await settle(() => view.result.current.screen.goForward());

        expect(asked(view, COOKING_STEP_FOCUS_ID)).toBe(true);
    });

    it('asks for the Finish question, not the button it replaced, when no timer holds the focus', async () => {
        const view = await mount();

        await settle(() => view.result.current.screen.section.start());
        await settle(() => view.result.current.screen.goForward());
        await settle(() => view.result.current.screen.actions.primary.onPress());
        await settle(() => view.result.current.screen.focusAfterGone());

        expect(view.result.current.screen.question).toBeDefined();
        expect(asked(view, TIMER_FINISH_FOCUS_ID)).toBe(true);
    });

    it('asks for the title on Done, and for the step’s words after Cook it again', async () => {
        const view = await mount();

        await settle(() => view.result.current.screen.goForward());
        await settle(() => view.result.current.screen.goForward());

        expect(asked(view, COOKING_DONE_TITLE_FOCUS_ID)).toBe(true);

        // Done ignores a press until it has settled (S24).
        await act(async () => new Promise((resolve) => setTimeout(resolve, DONE_SETTLE_MS)));
        await settle(() => view.result.current.model.done?.actions.quiet.onPress());

        expect(asked(view, COOKING_STEP_FOCUS_ID)).toBe(true);
    });
});

/**
 * The one alarm sound the app root injects: the instance a tap primes is the same object after the cook leaves cooking
 * mode and comes back, because the provider above the screens holds it and the screens only read it.
 */
describe('the alarm sound across leaving and re-entering cooking mode', () => {
    it('hands every visit the one injected object, and a priming tap on each visit reaches it', async () => {
        const prime = vi.fn();
        const play = vi.fn();
        const sound: AlarmSound = { prime, play, stop: vi.fn() };
        const seen: AlarmSound[] = [];

        const Visit = (): ReactNode => {
            seen.push(useAlarmSound());

            const { section } = useScreen().screen;
            const row = section.view.kind === 'open' ? section.view.rows.at(0) : undefined;

            return (
                <>
                    <button type="button" onClick={section.start}>
                        start
                    </button>
                    <button type="button" onClick={section.open}>
                        open
                    </button>
                    <button type="button" onClick={row?.kind === 'running' ? () => section.pause(row) : undefined}>
                        pause
                    </button>
                    <button type="button" onClick={row?.kind === 'paused' ? () => section.resume(row) : undefined}>
                        resume
                    </button>
                </>
            );
        };

        const Wrapper = providers(sound);
        const Root = ({ inCooking }: { readonly inCooking: boolean }) => (
            <Wrapper>{inCooking ? <Visit /> : null}</Wrapper>
        );
        const press = async (name: string) => settle(() => fireEvent.click(screen.getByRole('button', { name })));
        const view = render(<Root inCooking />);
        await settle();

        await press('start');

        expect(prime).toHaveBeenCalledTimes(1);

        view.rerender(<Root inCooking={false} />);
        view.rerender(<Root inCooking />);
        await act(async () => {
            await Promise.resolve();
        });
        await press('open');
        await press('pause');
        await press('resume');

        expect(prime).toHaveBeenCalledTimes(2);
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.every((heard) => heard === sound)).toBe(true);
        expect(play).not.toHaveBeenCalled();
    });
});
