/**
 * designer2's second look (D203) on web. jsdom lays nothing out, so these rows hold which rule each part takes; her
 * pictures hold the look.
 *
 * Mutation lens: keep the recipe column on a sideways end page, draw a ring inside its row, drop a ring, or put a value
 * back to what it was, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { gapCss } from '@commise/ui/gap';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CookingEnd } from '../CookingEnd.js';
import { NowStepLine } from '../NowStepLine.js';
import { NowStepText } from '../NowStepText.js';
import { BEHIND_DOCK_BEYOND_CLASS, PAGE_CLASS, pageEdges } from '../pageLayout.js';
import type { NowLine } from '../pageView.js';
import { PreviousStep } from '../PreviousStep.js';

afterEach(cleanup);

const LINE: NowLine = { text: 'Boil.', ticked: false, current: true, focus: true, time: undefined };
const UNNUMBERED = '[@media(min-width:640px)_and_(max-height:416px)_and_(max-width:39.99rem)]';

describe('the end page sideways', () => {
    it('takes the whole width, calm behind both corners of the dock', () => {
        expect(PAGE_CLASS.endReading).not.toContain('62%');
        expect(PAGE_CLASS.behindDock).not.toContain('bg-reading-ground');
        expect(BEHIND_DOCK_BEYOND_CLASS.paperCalm).not.toContain('bg-reading-ground');
        expect(BEHIND_DOCK_BEYOND_CLASS.readingGround).toContain('(max-height:416px)]:bg-reading-ground');
    });
});

describe('the focus rings', () => {
    const provided = (node: ReactElement) =>
        render(<FocusRequestProvider store={createFocusRequestStore()}>{node}</FocusRequestProvider>);

    it('stands outside a tick row', () => {
        provided(<NowStepLine stepCount={6} line={LINE} onToggle={vi.fn()} />);

        expect(screen.getByRole('checkbox').className).toContain(FOCUS_RING_CLASS.offset);
    });

    it.each([
        ['the words of a one-line step', () => <NowStepText stepCount={6} line={LINE} />, 'p'],
        ['the title of the end page', () => <CookingEnd title="All done" words="Enjoy it." />, 'h1'],
    ])('shows on %s', (_name, part, tag) => {
        const { container } = provided(part());
        const target = container.querySelector(tag);

        expect(target?.className).toContain(FOCUS_RING_CLASS.offset);
        expect(target?.className).toContain('rounded-md');
    });
});

describe('the space around the step', () => {
    it('draws the step before as body text, a section above the step', () => {
        const { container } = render(<PreviousStep stepCount={6} step={{ number: 1, lines: ['Boil.'], time: '' }} />);

        expect(container.querySelector('p')?.className).toContain('text-body');
        // A section gap beside step text: 28 at default text, 56 at 200%.
        // Written through the house gap rule: 0px + 1.75rem.
        expect((container.firstElementChild as HTMLElement).style.paddingBottom).toBe(gapCss('section', 'stepText'));
    });

    it('stands the tick of the step before on the middle of its first line, at any text size', () => {
        const { container } = render(<PreviousStep stepCount={6} step={{ number: 1, lines: ['Boil.'], time: '' }} />);

        // The box is as high as a body line (1.5rem), so it grows with the words.
        expect(container.querySelector('svg')?.parentElement?.className.split(' ')).toEqual(
            expect.arrayContaining(['flex', 'h-[1.5rem]', 'items-center']),
        );
    });

    it('stands the words of a one-line step 20 above what follows, 36 at 200%', () => {
        const { container } = render(<NowStepText stepCount={6} line={LINE} />);

        // The step's own gap is 8.
        expect(container.querySelector('p')?.className).toContain('mb-[calc(1rem-4px)]');
    });
});

describe('a sideways page', () => {
    it('draws a line at the left of the coming steps', () => {
        expect(PAGE_CLASS.beside.split(' ')).toEqual(expect.arrayContaining(['border-s', 'border-line-rule']));
    });

    it('starts and ends at 24 where the number is out, in line with Exit', () => {
        const edges = pageEdges({ width: 667, height: 375, scale: 2 });

        expect([edges.now, edges.coming]).toEqual([
            { start: 24, end: 24 },
            { start: 24, end: 24 },
        ]);

        for (const rule of [PAGE_CLASS.now, PAGE_CLASS.coming]) {
            expect(rule).toContain(`${UNNUMBERED}:ps-[24px]`);
            expect(rule).toContain(`${UNNUMBERED}:pe-[24px]`);
        }
    });

    it('keeps 16 on an upright phone with no number', () => {
        expect(pageEdges({ width: 320, height: 640, scale: 2 }).now).toEqual({ start: 16, end: 16 });
    });
});
