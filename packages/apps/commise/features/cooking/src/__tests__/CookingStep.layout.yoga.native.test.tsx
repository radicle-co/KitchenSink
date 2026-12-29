/**
 * CL-651 on native, in the real Yoga engine: every run of letters the phone cannot break fits the column the line's
 * text is laid out in. The words are measured in the app's own font file, not in the generated width table the fit
 * reads. A device run stays the authority.
 *
 * Red on planted defects (2026-12-28), each in `fitRow`: a row that hangs though a word misses the column beside the
 * box failed the 390 pt, 1.5x row; the role and words returned unfitted failed all three large-text rows.
 */
import { asLoadedFace, measureTextWidth } from '@commise/ui/testing/measure-text';
import { renderWithTamagui, resolvedStyle } from '@commise/ui/testing/tamagui';
import { layOutTextWidth } from '@commise/ui/testing/yoga-text-width';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width }),
    };
});

import { CookingStep } from '../CookingStep.native.js';
import type { CookingLineView } from '../cookingViewProps.js';

afterEach(cleanup);

const line = (text: string): CookingLineView => ({ key: text, text, checked: false, onToggle: vi.fn() });

const FOCUS = 'Add Worcestershire.';
const OTHERS = ['Bring the butter to room temperature.', 'Die Schwarzwälderkirschtorte servieren.'];

/** The innermost element holding all of the line's words. */
const textOf = (name: string): HTMLElement => {
    const found = [...document.body.querySelectorAll<HTMLElement>('*')]
        .filter((element) => element.textContent.replace(/^\u200b/, '').replaceAll('\u00ad', '') === name)
        .filter((element) => resolvedStyle(element, 'fontSize') !== '')
        .at(-1);

    if (found === undefined) {
        throw new Error(`Nothing draws "${name}".`);
    }

    return found;
};

/** The runs the phone cannot break: a space or a soft hyphen ends one, and a soft hyphen draws a hyphen. */
const pieces = (drawn: string): readonly string[] =>
    drawn.split(/\s+/u).flatMap((word) => {
        const parts = word.split('\u00ad');

        return parts.map((part, index) => (index === parts.length - 1 ? part : `${part}-`));
    });

describe('CookingStep (native) line columns, in the real Yoga engine', () => {
    it.each([
        ['a 320 pt window at the largest text', 320, 2],
        ['a 390 pt window at the largest text', 390, 2],
        ['a 390 pt window at 1.5x text', 390, 1.5],
        ['a 390 pt window at the default text', 390, 1],
    ])('holds every piece of every line in %s', (_name, width, scale) => {
        viewport.width = width;
        const { container } = renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                focus={line(FOCUS)}
                then={OTHERS.map(line)}
            />,
            'light',
            scale,
        );
        const step = screen.getByRole('region', { name: 'Step 2 of 4' });

        expect(container.contains(step)).toBe(true);

        for (const name of [FOCUS, ...OTHERS]) {
            const text = textOf(name);
            const column = layOutTextWidth(step, text, width);
            const size = Number.parseFloat(resolvedStyle(text, 'fontSize'));
            const face = asLoadedFace('Inter_400Regular');

            for (const piece of pieces(text.textContent)) {
                expect(measureTextWidth(piece, face, size), `"${piece}" in ${String(column)}`).toBeLessThanOrEqual(
                    column,
                );
            }

            expect(column).toBeGreaterThan(0);
        }
    });
});
