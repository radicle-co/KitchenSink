/**
 * The spacing of the web parts. The picture's pads are px at every text size: a rem one doubles at 200% (D192).
 *
 * Mutation lens: give a web part a rem pad, gap or least height, and its row fails.
 */
import { cleanup, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ComingSteps } from '../ComingSteps.js';
import { CookingDock } from '../CookingDock.js';
import { CookingDockActions } from '../CookingDockActions.js';
import { CookingEnd } from '../CookingEnd.js';
import { CookingHeading } from '../CookingHeading.js';
import { NowStep } from '../NowStep.js';
import { NowStepLine } from '../NowStepLine.js';
import { PreviousStep } from '../PreviousStep.js';

afterEach(cleanup);

/** A spacing utility with a step of Tailwind's rem scale; `0` does not grow. */
const REM_SPACING = /(?:^|:)-?(?:p[xytbse]?|m[xytbse]?|gap(?:-[xy])?|min-h)-(?:[1-9]|\[[\d.]+rem)/;

const step = { number: 5, lines: ['Add the orzo.'], time: '8 min' };
const noop = vi.fn();

/** The part's own elements: a `Button` brings the design system's pads. */
const remClasses = (root: Element): string[] =>
    [...root.querySelectorAll('*')]
        .filter((element) => element.closest('button:not([role="checkbox"])') === null)
        .flatMap((element) => (element.getAttribute('class') ?? '').split(' '))
        .filter((name) => REM_SPACING.test(name));

describe('the web parts', () => {
    it('counts a written rem as a rem spacing', () => {
        expect(REM_SPACING.test('gap-[1rem]')).toBe(true);
    });

    it.each<[string, ReactElement]>([
        [
            'the step',
            <NowStep key="now" stepCount={6} label="Step 4" number={4}>
                words
            </NowStep>,
        ],
        [
            'a tick row',
            <NowStepLine
                key="line"
                stepCount={12}
                line={{ text: 'Salt.', ticked: false, current: true, focus: true, time: undefined }}
                onToggle={noop}
            />,
        ],
        ['the step before', <PreviousStep key="previous" stepCount={6} step={step} />],
        [
            'the coming steps',
            <ComingSteps
                key="coming"
                stepCount={6}
                coming={{ next: step, later: [step], afterOnPhone: step }}
                lastWords={undefined}
            />,
        ],
        ['the header', <CookingHeading key="heading" exit={{ label: 'Exit', name: 'Exit cooking', onPress: noop }} />],
        [
            'the dock',
            <CookingDock key="dock" ground="paperRaised">
                section
            </CookingDock>,
        ],
        [
            'the dock’s buttons',
            <CookingDockActions
                key="actions"
                quiet={{ label: 'Back', onPress: noop }}
                primary={{ label: 'Next step', onPress: noop }}
            />,
        ],
        ['the end', <CookingEnd key="end" title="Done" words="Enjoy." />],
    ])('spaces %s in px', (_name, part) => {
        const { container } = render(part);

        expect(remClasses(container)).toEqual([]);
    });
});
