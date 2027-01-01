/**
 * The section drawn from its mediator on web: the cook opens it, pauses, cancels, takes back and closes.
 *
 * Mutation lens: wire a button to another action, name a button without its timer, or open and close nothing, and a row
 * fails.
 */
import { NO_TIMER } from '@kitchensink/cooking-core';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type FC, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { timerPrimaryFocusId } from '../../cookingFocusIds.js';
import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { makeEndedAway, makeRunning } from '../__fixtures__/makeSectionTimers.js';
import { PAGE_CLASS } from '../../page/pageLayout.js';
import { doneRowForm } from '../openLayout.js';
import { timerSectionElement } from '../timerSectionElement.js';
import { useTimerSection } from '../useTimerSection.js';
import { snugButtonHeight } from '@commise/ui/button';

beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const room = { width: 390, height: 844, scale: 1 };
const focus = createFocusRequestStore();

const Section: FC<{ readonly size?: typeof room }> = ({ size = room }) => {
    const model = useTimerSection({
        recipeId: 'r1',
        recipeOf: () => undefined,
        language: 'en',
        locale: 'en-US',
        press: 'tap',
        room: size,
        focus,
        focusAfterGone: () => undefined,
        step: { stepIndex: 0, lines: ['Boil for 5 min.'], timerSeconds: 300, stepDigest: 'd' },
    });
    const section: ReactElement | null = timerSectionElement(model, { room: size });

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

describe('timerSectionElement', () => {
    it('opens the closed bar, pauses, resumes, cancels, takes back and closes', () => {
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
        expect(screen.getByRole('heading', { name: '1 timer' })).toBeTruthy();
        press(/^Pause .* timer$/u);
        press(/^Resume .* timer$/u);
        press(/^Cancel .* timer$/u);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Undo, .* timer$/u }));
        press(/^Undo, .* timer$/u);
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pause .* timer$/u }));
        expect(screen.getByRole('button', { name: /^Pause .* timer$/u })).toBeTruthy();
        press('Close');
        expect(screen.queryByRole('heading', { name: '1 timer' })).toBeNull();
        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
    });

    it('gives the open section its own strip and sides, and closes on a pull down on the strip alone', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        const { container } = render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section size={{ width: 667, height: 375, scale: 1 }} />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('begin');
        press(/Open\.$/u);
        const classed = (classes: string) =>
            [...container.querySelectorAll('div')].filter((node) => node.className.includes(classes));
        const [strip] = classed(PAGE_CLASS.openStrip);

        expect(classed(PAGE_CLASS.openSection)).not.toHaveLength(0);
        expect(screen.queryByRole('heading', { name: '1 timer' })).toBeNull();

        const pointer = (type: string, y: number, at: number): MouseEvent => {
            const made = new MouseEvent(type, { bubbles: true, clientX: 0, clientY: y });
            Object.defineProperty(made, 'timeStamp', { value: at });
            Object.defineProperty(made, 'isPrimary', { value: true });

            return made;
        };

        fireEvent(strip!, pointer('pointerdown', 0, 1000));
        fireEvent(strip!, pointer('pointerup', 120, 1400));

        expect(screen.getByRole('button', { name: /Open\.$/u })).toBeTruthy();
    });

    it('opens on a pull up on the closed bar', () => {
        const { Wrapper } = makeCookingWrapper(createTimerStore(NO_TIMER));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('begin');
        const bar = screen.getByRole('button', { name: /Open\.$/u });

        fireEvent.pointerDown(bar, { clientX: 0, clientY: 200, buttons: 1, isPrimary: true });
        fireEvent.pointerUp(bar, { clientX: 0, clientY: 80, buttons: 0 });

        expect(screen.getByRole('heading', { name: '1 timer' })).toBeTruthy();
    });

    it.each([1, 1.5, 2])('counts a row button as high as mdSnug draws it, at %s', (scale) => {
        const { nameWidth } = doneRowForm(
            ['x'],
            { add: '', stop: '' },
            { room: { ...room, width: 1200, scale }, width: 1000 },
        );

        expect(1000 - 88 - nameWidth).toBeCloseTo(2 * snugButtonHeight(scale, 'mdSnug'));
    });
});

describe('the open section', () => {
    const Opened: FC<{ readonly height: number; readonly width: number }> = ({ height, width }) => {
        const model = useTimerSection({
            recipeId: 'r1',
            recipeOf: () => undefined,
            language: 'en',
            locale: 'en-US',
            press: 'tap',
            room: { width, height, scale: 1 },
            focus,
            focusAfterGone: () => undefined,
            step: { stepIndex: 0, lines: [], timerSeconds: undefined, stepDigest: 'd' },
        });
        const section = timerSectionElement(model, { room: { width, height, scale: 1 } });

        return (
            <>
                <button type="button" onClick={model.open}>
                    open
                </button>
                {section}
            </>
        );
    };

    const openWith = (height: number, width = 390) => {
        const timers = [
            makeEndedAway({ id: 'a' }),
            makeEndedAway({ id: 'b' }),
            makeRunning({ id: 'c', endsAt: Date.now() + 60_000 }),
        ];
        const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
        const drawn = render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Opened height={height} width={width} />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('open');

        return drawn.container;
    };

    it('gives each row a ground of its own, with a line between two done rows', () => {
        const container = openWith(844);

        const grounds = [...container.querySelectorAll('[data-ground]')].map((area) =>
            area.getAttribute('data-ground'),
        );
        expect(grounds).toEqual(['ringing', 'ringing', 'paperRaised']);
        expect(container.querySelectorAll('[data-ground] [data-ground]')).toHaveLength(0);
        expect(container.querySelectorAll('.h-px.bg-on-ringing')).toHaveLength(1);
        // The line lies on the top edge of the second amber area, outside the row's pads.
        expect(container.querySelectorAll('[data-ground="ringing"] > .h-px:first-child')).toHaveLength(1);
    });

    it('limits the rows of eight timers to four whole rows and the fade (AE11)', () => {
        const timers = Array.from({ length: 8 }, (_, index) =>
            makeRunning({ id: String(index), endsAt: Date.now() + 60_000 }),
        );
        const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
        const { container } = render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Opened height={844} width={390} />
                </FocusRequestProvider>
            </Wrapper>,
        );
        press('open');

        expect(container.querySelectorAll('[style*="max-height: 364px"]')).toHaveLength(1);
    });

    it('leaves the heading out where it stands beside the buttons', () => {
        openWith(375, 667);

        expect(screen.queryByRole('heading')).toBeNull();
        expect(screen.getAllByRole('group')).not.toHaveLength(0);
    });
});

describe('two running rows', () => {
    const drawTwo = () => {
        const timers = [
            makeRunning({ id: 'a', endsAt: Date.now() + 60_000 }),
            makeRunning({ id: 'b', endsAt: Date.now() + 120_000 }),
        ];
        const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: [] }));
        render(
            <Wrapper>
                <FocusRequestProvider store={focus}>
                    <Section />
                </FocusRequestProvider>
            </Wrapper>,
        );
    };

    it('gives the focus to the second row’s Pause when that row is asked for', () => {
        drawTwo();
        press(/Open\.$/u);
        const pause = screen.getAllByRole('button', { name: /^Pause .* timer$/u })[1]!;

        act(() => {
            focus.request(timerPrimaryFocusId('b'));
        });

        expect(document.activeElement).toBe(pause);
    });

    it('stands in no live region, closed or open', () => {
        drawTwo();
        // The time changes each second: a screen reader would speak it each second from inside a live region.
        const spoken = () =>
            screen
                .getAllByText(/\d:\d\d/u)
                .filter((node) => node.closest('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]'));

        expect(spoken()).toEqual([]);
        press(/Open\.$/u);
        expect(spoken()).toEqual([]);
    });
});
