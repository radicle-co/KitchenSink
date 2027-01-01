/**
 * The section drawn from its mediator on native: the cook opens it, pauses and closes.
 *
 * Mutation lens: draw a web part, or wire a button to another action, and a row fails.
 */
import { NO_TIMER } from '@kitchensink/cooking-core';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { type FC, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.native.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { timerSectionElement } from '../timerSectionElement.js';
import { useTimerSection } from '../useTimerSection.js';

const focused = vi.hoisted(() => vi.fn<(node: Element, type: string) => void>());
const backs = vi.hoisted((): { press: (() => boolean) | undefined } => ({ press: undefined }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: focused },
        BackHandler: {
            addEventListener: (_name: string, listener: () => boolean) => {
                backs.press = listener;

                return { remove: () => (backs.press = undefined) };
            },
        },
    };
});

afterEach(cleanup);

const focus = createFocusRequestStore();

const Section: FC = () => {
    const model = useTimerSection({
        recipeId: 'r1',
        recipeOf: () => undefined,
        language: 'en',
        locale: 'en-US',
        press: 'tap',
        scale: 1,
        width: 358,
        focus,
        hint: { wasShown: async () => Promise.resolve(true), markShown: async () => Promise.resolve() },
        step: { stepIndex: 0, lines: ['Boil for 5 min.'], timerSeconds: 300, stepDigest: 'd' },
    });
    const section: ReactElement | null = timerSectionElement(model, {
        room: { width: 390, height: 844, scale: 1 },
        width: 358,
    });

    return (
        <>
            <button type="button" onClick={model.start}>
                begin
            </button>
            {section}
        </>
    );
};

const press = (name: string | RegExp) => {
    act(() => {
        fireEvent.click(screen.getByRole('button', { name }));
    });
};

describe('timerSectionElement on native', () => {
    it('opens the closed bar, pauses, and closes on Back', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );

        press('begin');
        press(/Open\.$/u);
        press(/^Pause .* timer$/u);
        expect(screen.getByRole('button', { name: /^Resume .* timer$/u })).toBeTruthy();
        press(/^Cancel .* timer$/u);
        expect(focused).toHaveBeenLastCalledWith(screen.getByRole('button', { name: /^Undo, .* timer$/u }), 'focus');
        press(/^Undo, .* timer$/u);
        expect(focused).toHaveBeenLastCalledWith(screen.getByRole('button', { name: /^Resume .* timer$/u }), 'focus');
        act(() => {
            expect(backs.press?.()).toBe(true);
        });
        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
        // With the section closed, Back is not the tray's.
        expect(backs.press?.()).toBe(false);
    });
});
