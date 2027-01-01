/**
 * The parts around the now step on native: the step before, the servings note and the coming steps.
 *
 * Mutation lens: show the later steps on a phone, show the phone's second step on a tablet, or drop a stored time, and a
 * row fails.
 */
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width, height: 1000 }),
    };
});

import { ComingSteps } from '../ComingSteps.native.js';
import type { ComingView } from '../pageView.js';
import { PreviousStep } from '../PreviousStep.native.js';
import { ServingsNote } from '../ServingsNote.native.js';

afterEach(() => {
    cleanup();
    viewport.width = 390;
});

const VIEW: ComingView = {
    next: { number: 5, lines: ['Add the orzo.', 'Stir it.'], time: '8 min' },
    later: [
        { number: 6, lines: ['Drain.', 'Season.'], time: undefined },
        { number: 7, lines: ['Serve.'], time: undefined },
    ],
    afterOnPhone: { number: 6, lines: ['Drain.'], time: undefined },
};

const FIRST = 'Then step\u00a05 · 8 minAdd the orzo.Stir it.';

/** The coming steps’ own column: the parent of the next step’s block. */
const columnOf = (): Element => screen.getByText('Add the orzo.').parentElement?.parentElement ?? document.body;

describe('ComingSteps (native)', () => {
    it('shows one more step on a phone, by its first line', () => {
        const { container } = render(<ComingSteps stepCount={6} coming={VIEW} lastWords={undefined} />);

        expect(container.textContent).toBe(`${FIRST}After that, step\u00a06Drain.`);
    });

    it('shows every later step in full where the steps flow on', () => {
        viewport.width = 800;
        const { container } = render(<ComingSteps stepCount={6} coming={VIEW} lastWords={undefined} />);

        expect(container.textContent).toBe(`${FIRST}After that, step\u00a06Drain.Season.Step\u00a07Serve.`);
    });

    it('pads from the edge of the page, and names each line by the cook’s words', () => {
        const { container } = render(<ComingSteps stepCount={6} coming={VIEW} lastWords={undefined} />);

        expect([...container.querySelectorAll('div')].map((div) => resolvedStyle(div, 'paddingInlineStart'))).toContain(
            '48px',
        );
        expect(screen.getByText('Add the orzo.').getAttribute('aria-label')).toBe('Add the orzo.');
    });

    it('centres its column where it has one, and fills the width of a phone', () => {
        const alignSelf = (width: number) => {
            viewport.width = width;
            render(<ComingSteps stepCount={6} coming={VIEW} lastWords={undefined} />);
            const value = resolvedStyle(columnOf(), 'alignSelf');
            cleanup();

            return value;
        };

        expect(alignSelf(800)).toBe('center');
        expect(alignSelf(390)).not.toBe('center');
    });

    it('adds no empty part where there are no last words', () => {
        render(<ComingSteps stepCount={6} coming={VIEW} lastWords={undefined} />);

        // The next step and the phone’s second step.
        expect(columnOf().childElementCount).toBe(2);
    });

    it('says the last words on the last step', () => {
        const { container } = render(
            <ComingSteps
                stepCount={6}
                coming={{ next: undefined, later: [], afterOnPhone: undefined }}
                lastWords="This is the last step."
            />,
        );

        expect(container.textContent).toBe('This is the last step.');
    });
});

describe('PreviousStep (native)', () => {
    it('shows the first line of the step before, and says which step it is', () => {
        const { container } = render(
            <PreviousStep stepCount={6} step={{ number: 3, lines: ['Boil.', 'Salt it.'], time: '3 min' }} />,
        );

        expect(container.textContent).toBe('Boil.');
        expect(screen.getByText('Boil.').getAttribute('aria-label')).toBe('Step\u00a03 Boil.');
    });
});

describe('ServingsNote (native)', () => {
    it('says its words', () => {
        render(<ServingsNote note="The steps give amounts for 2." />);

        expect(screen.getByText('The steps give amounts for 2.')).toBeTruthy();
    });
});

describe('a word wider than the room (native)', () => {
    const LONG = 'Incomprehensibilities.';

    it('breaks at a marked point in the coming steps', () => {
        viewport.width = 160;
        const { container } = render(
            <ComingSteps
                stepCount={6}
                coming={{ next: { number: 5, lines: [LONG], time: undefined }, later: [], afterOnPhone: undefined }}
                lastWords={undefined}
            />,
        );

        expect(container.textContent).toContain('\u00ad');
    });

    it('breaks at a marked point in the step before, and keeps the whole word as its name', () => {
        viewport.width = 160;
        const { container } = render(
            <PreviousStep stepCount={6} step={{ number: 3, lines: [LONG], time: undefined }} />,
        );

        expect(container.textContent).toContain('\u00ad');
        expect(container.querySelector('[aria-label]')?.getAttribute('aria-label')).toBe(`Step\u00a03 ${LONG}`);
    });
});
