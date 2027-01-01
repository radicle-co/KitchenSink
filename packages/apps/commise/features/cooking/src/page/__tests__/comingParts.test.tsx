/**
 * The parts around the now step on web: the step before, the servings note and the coming steps.
 *
 * Mutation lens: draw the later steps on a phone, or show a time the view does not hold, and a row fails.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ComingSteps } from '../ComingSteps.js';
import { PAGE_CLASS } from '../pageLayout.js';
import type { ComingView } from '../pageView.js';
import { PreviousStep } from '../PreviousStep.js';
import { ServingsNote } from '../ServingsNote.js';

afterEach(cleanup);

const view = (over: Partial<ComingView> = {}): ComingView => ({
    next: { number: 5, lines: ['Add the orzo.', 'Stir it.'], time: '8 min' },
    later: [
        { number: 6, lines: ['Drain.', 'Season.'], time: undefined },
        { number: 7, lines: ['Serve.'], time: undefined },
    ],
    afterOnPhone: { number: 6, lines: ['Drain.'], time: undefined },
    ...over,
});

describe('PreviousStep', () => {
    it('shows the first line of the step before, and says which step it is', () => {
        const { container } = render(
            <PreviousStep stepCount={6} step={{ number: 3, lines: ['Boil.', 'Salt it.'], time: '3 min' }} />,
        );

        expect(container.textContent).toBe('Step\u00a03 Boil.');
        expect(screen.getByText(/Step\s3/).className).toContain('sr-only');
    });
});

describe('ServingsNote', () => {
    it('is a note with its words', () => {
        render(<ServingsNote note="The steps give amounts for 2." />);

        expect(screen.getByRole('note').textContent).toBe('The steps give amounts for 2.');
    });
});

describe('ComingSteps', () => {
    it('names the first coming step with its stored time and shows all its lines', () => {
        const { container } = render(
            <ComingSteps stepCount={6} coming={view({ later: [], afterOnPhone: undefined })} lastWords={undefined} />,
        );

        expect(container.textContent).toBe('Then step\u00a05 · 8 minAdd the orzo.Stir it.');
    });

    it('draws the later steps in one block and the phone block in another, each hidden on the other width', () => {
        render(<ComingSteps stepCount={6} coming={view()} lastWords={undefined} />);
        const [flows, phone] = screen
            .getAllByText(/After that, step\s6/)
            .map((label) => label.closest('[class*="min-[1024px]"]'));

        expect(flows?.className).toBe(PAGE_CLASS.flows);
        expect(flows?.textContent).toBe('After that, step\u00a06Drain.Season.Step\u00a07Serve.');
        expect(phone?.className).toBe(PAGE_CLASS.phoneOnly);
        expect(phone?.textContent).toBe('After that, step\u00a06Drain.');
    });

    it('draws the next step’s lines at the body size and a later step’s at the small size', () => {
        render(<ComingSteps stepCount={6} coming={view({ afterOnPhone: undefined })} lastWords={undefined} />);

        expect(screen.getByText('Add the orzo.').className).toContain('text-body');
        expect(screen.getByText('Drain.').className).toContain('text-meta');
    });

    it('pads the block from the step and the page’s edge, and adds no empty part that would add a gap', () => {
        const { container } = render(
            <ComingSteps stepCount={6} coming={view({ later: [], afterOnPhone: undefined })} lastWords={undefined} />,
        );
        const root = container.firstElementChild;

        expect(root?.className.split(' ')).toEqual(expect.arrayContaining(['pt-[24px]', 'gap-[16px]', 'ps-[48px]']));
        expect(root?.childElementCount).toBe(1);
    });

    it('says the last words on the last step and names no step', () => {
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

describe('a word wider than the row', () => {
    const LONG = 'Incomprehensibilities.';

    it('breaks at a marked point in the coming steps', () => {
        const { container } = render(
            <ComingSteps
                stepCount={6}
                coming={{ next: { number: 5, lines: [LONG], time: undefined }, later: [], afterOnPhone: undefined }}
                lastWords={undefined}
            />,
        );

        expect(container.textContent).toContain('\u00ad');
    });

    it('breaks at a marked point in the step before', () => {
        const { container } = render(
            <PreviousStep stepCount={6} step={{ number: 3, lines: [LONG], time: undefined }} />,
        );

        expect(container.textContent).toContain('\u00ad');
    });
});
