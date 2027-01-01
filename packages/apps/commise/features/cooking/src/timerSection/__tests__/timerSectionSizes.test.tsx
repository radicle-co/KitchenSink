/**
 * The section as its factory draws it at large text and narrow widths.
 *
 * Mutation lens: drop the bleed of Close, keep the wide done row on the narrowest page, or let the count follow a name
 * on its own row, and a row fails.
 */
import type { TimerState } from '@kitchensink/cooking-core';
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FC } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeCookingWrapper } from '../../__fixtures__/makeCookingWrapper.js';
import { createTimerStore } from '../../timer/timerStore.js';
import { makeEndedAway, makeRunning } from '../__fixtures__/makeSectionTimers.js';
import { PAGE_CLASS } from '../../page/pageLayout.js';
import { timerSectionElement } from '../timerSectionElement.js';
import { TrayRowFrame } from '../TrayRowFrame.js';
import { useTimerSection } from '../useTimerSection.js';

afterEach(cleanup);

const focus = createFocusRequestStore();

const Section: FC<{ readonly room: { width: number; height: number; scale: number } }> = ({ room }) => {
    const model = useTimerSection({
        recipeId: 'r1',
        recipeOf: () => undefined,
        language: 'en',
        locale: 'en-US',
        press: 'tap',
        room,
        focus,
        hint: { wasShown: async () => Promise.resolve(true), markShown: async () => Promise.resolve() },
        step: { stepIndex: 0, lines: ['Boil for 5 min.'], timerSeconds: 300, stepDigest: 'd' },
    });

    return timerSectionElement(model, { room });
};

const draw = (state: TimerState, room: { width: number; height: number; scale: number }) => {
    const { Wrapper } = makeCookingWrapper(createTimerStore(state));

    return render(
        <Wrapper>
            <FocusRequestProvider store={focus}>
                <Section room={room} />
            </FocusRequestProvider>
        </Wrapper>,
    );
};

const open = () => {
    act(() => {
        fireEvent.click(screen.getByRole('button', { name: /Open\.$/u }));
    });
};

const running = { timers: [makeRunning({ id: 'a', endsAt: Date.now() + 60_000 })], undo: [] };
const done = { timers: [makeEndedAway({ id: 'a' })], undo: [] };

describe('Close’s row at 200% text', () => {
    it.each([
        [390, 'margin-block: -8px;'],
        [1000, 'margin-block: 0px;'],
    ])('hangs the taller button outside it on a narrow page alone (%s)', (width, bleed) => {
        draw(running, { width, height: 844, scale: 2 });
        open();

        expect(
            screen.getByRole('button', { name: 'Close' }).closest('[class~="me-[-12px]"]')?.getAttribute('style') ?? '',
        ).toBe(bleed);
    });
});

describe('a done row on the narrowest page', () => {
    it.each([
        [320, 'text-card-title'],
        [390, 'text-body-strong'],
    ])('names the timer in the role of its page (%s)', (width, role) => {
        draw(done, { width, height: 568, scale: 2 });
        open();

        expect(screen.getByRole('group', { name: /done/u }).firstElementChild?.className).toContain(role);
    });
});

describe('a closed bar whose name takes its own row', () => {
    it('counts the timers before it names this one', () => {
        const long = makeRunning({
            id: 'a',
            label: { kind: 'typed', text: 'Slow-roasted shoulder of lamb' },
            endsAt: Date.now() + 60_000,
        });
        const paused = makeRunning({ id: 'b', endsAt: Date.now() + 90_000 });
        draw({ timers: [long, paused], undo: [] }, { width: 320, height: 568, scale: 1 });
        const text = screen.getByRole('button', { name: /Open\.$/u }).textContent;

        expect(text.indexOf('2')).toBeLessThan(text.indexOf('Slow-roasted'));
    });
});

describe('the space above a row', () => {
    it.each([
        [8, 'pt-[8px]'],
        [12, 'pt-[12px]'],
    ] as const)('is %s, with the page’s pads at the sides', (above, pad) => {
        const { container } = render(
            <TrayRowFrame side={16} above={above}>
                <p>row</p>
            </TrayRowFrame>,
        );

        expect(container.firstElementChild?.className.split(' ')).toEqual(
            expect.arrayContaining(['pb-[12px]', pad, ...PAGE_CLASS.section.split(' ')]),
        );
    });
});
