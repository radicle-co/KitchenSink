/**
 * designer2's second look (D203) on native.
 *
 * Mutation lens: keep the recipe column on a sideways end page, leave its dock white beside the calm ground, or put a
 * value back to what it was, and a row fails.
 */
import { createFocusRequestStore, FocusRequestProvider } from '@commise/ui/focus-request';
import { render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { nativeTokens } from '@commise/ui/tokens/native';
import { Text } from '@commise/ui/text';
import { cleanup, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 844, height: 390, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), ...viewport }) };
});

import { ComingBeside } from '../ComingBeside.native.js';
import { CookingDock } from '../CookingDock.native.js';
import { CookingEndReading } from '../CookingEndReading.native.js';
import { NowStepText } from '../NowStepText.native.js';
import { PreviousStep } from '../PreviousStep.native.js';

afterEach(() => {
    cleanup();
    Object.assign(viewport, { width: 844, height: 390, fontScale: 1 });
});

const provided = (node: ReactElement) =>
    render(<FocusRequestProvider store={createFocusRequestStore()}>{node}</FocusRequestProvider>);

describe('the end page sideways (native)', () => {
    it('takes the whole width', () => {
        provided(
            <CookingEndReading label="Roast">
                <Text>Done</Text>
            </CookingEndReading>,
        );

        expect(resolvedStyle(screen.getByTestId('cooking-end-column'), 'width')).not.toContain('%');
    });

    it('is calm behind the dock, the given ground over it from the page’s edge beside the step', () => {
        provided(
            <CookingDock ground="paperRaised" beyond="paperCalm">
                <Text>Next</Text>
            </CookingDock>,
        );
        const ground = (testID: string) => resolvedStyle(screen.getByTestId(testID), 'backgroundColor');

        expect(resolvedStyle(screen.getByTestId('cooking-beyond-dock'), 'left')).toBe('0px');
        expect(ground('cooking-beyond-dock')).toBe(ground('cooking-behind-dock'));
    });
});

describe('the space around the step (native)', () => {
    it('draws the step before as body text, a section above the step', () => {
        provided(<PreviousStep stepCount={6} step={{ number: 1, lines: ['Boil.'], time: undefined }} />);

        expect(resolvedStyle(screen.getByText('Boil.'), 'fontSize')).toBe(
            `${String(nativeTokens.type.body.fontSize)}px`,
        );
        expect(resolvedStyle(screen.getByText('Boil.').parentElement as HTMLElement, 'paddingBottom')).toBe('28px');
    });

    it.each([1, 2])('stands the tick of the step before on the middle of its first line, at scale %i', (scale) => {
        viewport.fontScale = scale;
        const { container } = provided(
            <PreviousStep stepCount={6} step={{ number: 1, lines: ['Stir.'], time: undefined }} />,
        );
        const line = nativeTokens.type.body.lineHeight * scale;
        const boxes = Array.from(container.querySelectorAll<HTMLElement>('div')).filter(
            (node) => resolvedStyle(node, 'height') === `${String(line)}px`,
        );

        expect(boxes).toHaveLength(1);
        expect(resolvedStyle(boxes[0] as HTMLElement, 'justifyContent')).toBe('center');
    });

    it('keeps both gaps to the text’s size at a font scale of 2', () => {
        viewport.fontScale = 2;
        provided(
            <>
                <PreviousStep stepCount={6} step={{ number: 1, lines: ['Stir.'], time: undefined }} />
                <NowStepText
                    stepCount={6}
                    line={{ text: 'Boil.', ticked: false, current: true, focus: true, time: undefined }}
                />
            </>,
        );

        expect(resolvedStyle(screen.getByText('Stir.').parentElement as HTMLElement, 'paddingBottom')).toBe('56px');
        expect(resolvedStyle(screen.getByLabelText('Boil.').parentElement as HTMLElement, 'marginBottom')).toBe('28px');
    });

    it('stands the words of a one-line step 20 above what follows', () => {
        provided(
            <NowStepText
                stepCount={6}
                line={{ text: 'Boil.', ticked: false, current: true, focus: true, time: undefined }}
            />,
        );

        // The step's own gap is 8.
        expect(resolvedStyle(screen.getByLabelText('Boil.').parentElement as HTMLElement, 'marginBottom')).toBe('12px');
    });
});

describe('the coming steps beside a sideways step (native)', () => {
    it('have a line at their left', () => {
        const { container } = provided(
            <ComingBeside label="Coming steps">
                <Text>beside</Text>
            </ComingBeside>,
        );
        const lines = Array.from(container.querySelectorAll('div'), (node) =>
            resolvedStyle(node, 'borderInlineStartWidth'),
        );

        expect(lines).toContain('1px');
    });
});
