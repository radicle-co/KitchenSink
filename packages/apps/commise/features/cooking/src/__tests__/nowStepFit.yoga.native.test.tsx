/**
 * No word of a tickable line is cut on a phone, and a line keeps its checkbox, so a screen reader keeps its place. The
 * columns are laid out in the real Yoga engine and the words measured in the app's own font file. A device run stays the
 * authority.
 *
 * Mutation lens: break a line only by the row instead of the column beside the box, scale the row as well as the words,
 * key a row by its layout or by which line is current, or stop asking Android for the hyphen, and a row fails.
 */
import { asLoadedFace, measureTextWidth } from '@commise/ui/testing/measure-text';
import { renderWithTamagui, resolvedStyle } from '@commise/ui/testing/tamagui';
import { layOutTextWidth } from '@commise/ui/testing/yoga-text-width';
import { CATALOG_LANGUAGES } from '@kitchensink/recipe-core/locales/route-locales';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { useState, type FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390 }));
/** The Android hyphenation each drawn line asked for: react-native-web drops that prop. */
const hyphenation = vi.hoisted(() => new Map<string, unknown>());

vi.mock('@commise/ui/scroller-text', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/scroller-text')>();
    const { createElement } = await import('react');

    const ScrollerText = (props: Parameters<typeof actual.ScrollerText>[0]) => {
        const frequency = props.android_hyphenationFrequency;

        return createElement(
            'div',
            { 'data-hyphenation': frequency ?? 'unasked' },
            createElement(actual.ScrollerText, props),
        );
    };

    return { ...actual, ScrollerText };
});

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width }),
    };
});

import { NowStep } from '../page/NowStep.native.js';
import { NowStepLine } from '../page/NowStepLine.native.js';

afterEach(() => {
    cleanup();
    hyphenation.clear();
    viewport.width = 390;
});

const SHY = '\u00ad';
const LONG = 'Die Schwarzwälderkirschtorte servieren.';

const Line: FC<{ readonly text: string; readonly current?: boolean }> = ({ text, current = false }) => (
    <NowStepLine
        line={{ text, current, focus: false, ticked: false, time: undefined }}
        stepCount={4}
        onToggle={vi.fn()}
    />
);

/** The innermost element holding all of the line's words. */
const textOf = (name: string): HTMLElement => {
    const found = [...document.body.querySelectorAll<HTMLElement>('*')]
        .filter((element) => element.textContent.replaceAll(SHY, '') === name)
        .filter((element) => resolvedStyle(element, 'fontSize') !== '')
        .at(-1);

    if (found === undefined) {
        throw new Error(`Nothing draws "${name}".`);
    }

    return found;
};

const askedOf = (name: string) =>
    textOf(name).closest('[data-hyphenation]')?.getAttribute('data-hyphenation') ?? undefined;

/** The runs the phone cannot break: a space or a soft hyphen ends one, and a soft hyphen draws a hyphen. */
const pieces = (drawn: string): readonly string[] =>
    drawn.split(/\s+/u).flatMap((word) => {
        const parts = word.split(SHY);

        return parts.map((part, index) => (index === parts.length - 1 ? part : `${part}-`));
    });

/** Two lines whose current one moves at a press, as a tick moves it; the press also redraws at the window's width. */
const Lines: FC = () => {
    const [first, setFirst] = useState(true);

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setFirst(false);
                }}
            >
                move
            </button>
            <Line text={LONG} current={first} />
            <Line text="Serve." current={!first} />
        </>
    );
};

describe('the hyphenation patterns', () => {
    // Only English patterns are shipped: a new catalogue language needs its own.
    it('cover every language the app ships', () => {
        expect(CATALOG_LANGUAGES).toEqual(['en']);
    });
});

describe('a tickable line on a phone', () => {
    it('asks Android to draw the hyphen only where the words hold a break point', () => {
        viewport.width = 232;
        renderWithTamagui(
            <>
                <Line text={LONG} current />
                <Line text="Serve." />
            </>,
            'light',
            2,
        );

        expect(textOf(LONG).textContent).toContain(SHY);
        expect([askedOf(LONG), askedOf('Serve.')]).toEqual(['normal', 'unasked']);
    });

    // A row width divided by the text size as well would shrink the column twice.
    it('scales the words once, never the row width as well', () => {
        viewport.width = 600;
        renderWithTamagui(<Line text="Add Worcestershire." current />, 'light', 1);
        const size = Number.parseFloat(resolvedStyle(textOf('Add Worcestershire.'), 'fontSize'));
        cleanup();

        renderWithTamagui(<Line text="Add Worcestershire." current />, 'light', 2);

        expect(Number.parseFloat(resolvedStyle(textOf('Add Worcestershire.'), 'fontSize'))).toBe(2 * size);
        expect(textOf('Add Worcestershire.').textContent).toBe('Add Worcestershire.');
    });

    it('keeps the same checkbox when another line becomes current and the window changes how words break', () => {
        viewport.width = 1000;
        renderWithTamagui(<Lines />, 'light', 2);
        const before = screen.getByRole('checkbox', { name: LONG });
        expect(textOf(LONG).textContent).not.toContain(SHY);

        viewport.width = 232;
        fireEvent.click(screen.getByText('move'));

        expect(textOf(LONG).textContent).toContain(SHY);
        expect(screen.getByRole('checkbox', { name: LONG })).toBe(before);
    });

    it.each([
        ['a 320 pt window at the largest text', 320, 2],
        ['a 390 pt window at the largest text', 390, 2],
        ['a 390 pt window at 1.5x text', 390, 1.5],
        ['a 390 pt window at the default text', 390, 1],
    ])('holds every piece of every line in its column, in %s', (_name, width, scale) => {
        viewport.width = width;
        const names = ['Add Worcestershire.', 'Bring the butter to room temperature.', LONG];
        renderWithTamagui(
            <NowStep label="Step 2 of 4" number={undefined} stepCount={4}>
                {names.map((name, index) => (
                    <Line key={name} text={name} current={index === 0} />
                ))}
            </NowStep>,
            'light',
            scale,
        );
        const step = screen.getByRole('region', { name: 'Step 2 of 4' });
        const face = asLoadedFace('Inter_400Regular');

        for (const name of names) {
            const text = textOf(name);
            const column = layOutTextWidth(step, text, width);
            const size = Number.parseFloat(resolvedStyle(text, 'fontSize'));

            expect(column).toBeGreaterThan(0);

            for (const piece of pieces(text.textContent)) {
                expect(measureTextWidth(piece, face, size), `"${piece}" in ${String(column)}`).toBeLessThanOrEqual(
                    column,
                );
            }
        }
    });
});
