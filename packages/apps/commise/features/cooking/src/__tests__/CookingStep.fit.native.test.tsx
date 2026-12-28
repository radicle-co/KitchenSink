/**
 * CL-651 on native: no word of a cooking line is cut or broken unmarked. The step body fits each line to the row width
 * it is handed: it drops the hanging indent in a narrow column, steps the focus line down to `readingBody`, and soft
 * hyphenates a word too wide even there.
 */
import { checkBoxSideAt } from '@commise/ui/check-box-glyph';
import { ARIA_HIDDEN_CONTENT, renderWithTamagui } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { CATALOG_LANGUAGES } from '@kitchensink/recipe-core/locales/route-locales';
import { afterEach, describe, expect, it, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390, side: 0 }));

vi.mock('react-native-safe-area-context', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native-safe-area-context')>();

    return { ...actual, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: viewport.side, right: viewport.side }) };
});

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width }) };
});

import { cookingRowWidth, LINE_GAP } from '../cookingLayout.js';
import { CookingStep } from '../CookingStep.native.js';
import type { CookingLineView } from '../cookingViewProps.js';

afterEach(() => {
    cleanup();
    viewport.side = 0;
});

const SHY = '\u00ad';

const line = (text: string): CookingLineView => ({ key: text, text, checked: false, onToggle: vi.fn() });

/** Draw the step in a window that leaves a line row this wide: the step's two gutters are 16 each. */
const draw = (focus: string, rowWidth: number, scale: number) => {
    viewport.width = rowWidth + 32;

    return renderWithTamagui(
        <CookingStep label="Step 2 of 4" track={{ total: 4, position: 2 }} focus={line(focus)} then={[]} />,
        'light',
        scale,
    );
};

/** The element that draws the line's words: the innermost one holding all of them and nothing else. */
const textOf = (name: string): HTMLElement => {
    const found = [...document.body.querySelectorAll<HTMLElement>('*')]
        .filter((element) => element.textContent.replaceAll(SHY, '') === name)
        .filter((element) => element.style.fontSize !== '' || getComputedStyle(element).fontSize !== '')
        .at(-1);

    if (found === undefined) {
        throw new Error(`Nothing draws "${name}".`);
    }

    return found;
};

/** Whether the box is set inline at the start of the text, which the row does in a narrow column. */
const isInline = (name: string): boolean => textOf(name).childElementCount > 0;

describe('cookingRowWidth', () => {
    it.each([
        [360, 328],
        [390, 358],
        [799, 648],
        [800, 468],
        [820, 488],
        [1400, 648],
    ])('on a %d window is %d', (window, row) => {
        expect(cookingRowWidth(window, 0)).toBe(row);
    });

    // In landscape the frame pads the side safe areas, which the row does not get; the two panes follow the window.
    it('takes the side safe areas off the step column', () => {
        expect(cookingRowWidth(874, 124)).toBe(418);
    });
});

// Only English patterns are shipped (CL-651, staff P6): a new catalog language needs its own.
describe('the hyphenation patterns', () => {
    it('cover every language the app ships', () => {
        expect(CATALOG_LANGUAGES).toEqual(['en']);
    });
});

describe('CookingStep at large text (native)', () => {
    it('keeps the hanging indent and the 28 role at default text', () => {
        draw('Add Worcestershire.', 358, 1);

        expect(isInline('Add Worcestershire.')).toBe(false);
        expect(getComputedStyle(textOf('Add Worcestershire.')).fontSize).toBe('28px');
    });

    it('drops the hanging indent and steps down to readingBody, drawn at 36 once', () => {
        draw('Add Worcestershire.', 328, 2);

        expect(isInline('Add Worcestershire.')).toBe(true);
        expect(getComputedStyle(textOf('Add Worcestershire.')).fontSize).toBe('36px');
    });

    it('keeps a focus line whose words fit at 56', () => {
        draw('Add the oil.', 358, 2);

        expect(getComputedStyle(textOf('Add the oil.')).fontSize).toBe('56px');
    });

    // At 200 the column holds under 8 em of the 28 role but over 8 em of readingBody: the step down must not bring the
    // indent back.
    it('decides the indent on the unstepped size', () => {
        draw('Worcestershire', 200, 1);

        expect(getComputedStyle(textOf('Worcestershire')).fontSize).toBe('18px');
        expect(isInline('Worcestershire')).toBe(true);
    });

    it('is named by the line itself, though the drawn word carries soft hyphens', () => {
        draw('Die Schwarzwälderkirschtorte.', 328, 2);

        expect(screen.getByRole('checkbox', { name: 'Die Schwarzwälderkirschtorte.' })).toBeTruthy();
        expect(textOf('Die Schwarzwälderkirschtorte.').textContent).toContain(SHY);
    });

    // The empty view holds the box's place at the start of the first line, and the box is drawn over it.
    it('holds the box and its gap open at the start of an inline line, and draws the box', () => {
        draw('Add Worcestershire.', 328, 2);

        const spacer = textOf('Add Worcestershire.').firstElementChild;

        expect(spacer && getComputedStyle(spacer).width).toBe(
            `${String(checkBoxSideAt('readingBody', 2) + LINE_GAP.px)}px`,
        );
        expect(screen.getByRole('checkbox').querySelector(ARIA_HIDDEN_CONTENT)).not.toBeNull();
    });

    // 358 holds the word at 56; less 62 of side safe area a side, it does not.
    it('fits to the row the side safe areas leave', () => {
        viewport.side = 62;
        draw('temperature.', 358, 2);

        expect(getComputedStyle(textOf('temperature.')).fontSize).toBe('36px');
    });

    it('fits Up next by the same rule', () => {
        viewport.width = 360;
        renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                then={[]}
                upNext={{ overline: 'Up next', lead: 'Add Worcestershire.', rest: ['Die Schwarzwälderkirschtorte.'] }}
            />,
            'light',
            2,
        );

        expect(getComputedStyle(textOf('Add Worcestershire.')).fontSize).toBe('36px');
        expect(textOf('Die Schwarzwälderkirschtorte.').textContent).toContain(SHY);
    });
});
