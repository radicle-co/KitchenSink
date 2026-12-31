/**
 * CL-651 on native: no word of a cooking line is cut or broken unmarked. Each line row fits itself to the width it reads
 * from the device: it drops the hanging indent in a narrow column, steps the focus line down to `readingBody`, and soft
 * hyphenates a word too wide even there.
 */
import { checkBoxSideAt } from '@commise/ui/check-box-glyph';
import { spacing } from '@commise/ui/scale';
import { rgb, rolesFor } from '@commise/ui/testing/system-color-scheme';
import { ARIA_HIDDEN_CONTENT, renderWithTamagui, resolvedColour, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { CATALOG_LANGUAGES } from '@kitchensink/recipe-core/locales/route-locales';
import { useState, type FC, type ReactNode } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

const viewport = vi.hoisted(() => ({ width: 390, side: 0 }));
/** The words of each text drawn, with the Android hyphenation it asked for: react-native-web drops that prop. */
const hyphenation = vi.hoisted(() => new Map<string, unknown>());

vi.mock('@commise/ui/text', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/text')>();
    const { Children, createElement } = await import('react');

    const Text = (props: Record<string, unknown> & { readonly children?: ReactNode }) => {
        const words = Children.toArray(props.children)
            .filter((child) => typeof child === 'string')
            .join('');
        hyphenation.set(words.replaceAll('\u00ad', ''), props['android_hyphenationFrequency']);

        return createElement(actual.Text, props);
    };

    return { ...actual, Text };
});

vi.mock('react-native-safe-area-context', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native-safe-area-context')>();

    return { ...actual, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: viewport.side, right: viewport.side }) };
});

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        // react-native-web does not implement it; the focus move is asserted as the call it makes.
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: viewport.width }),
    };
});

import { cookingRowWidth, LINE_GAP, STEP_GUTTER } from '../cookingLayout.js';
import { CookingStep } from '../CookingStep.native.js';
import type { CookingLineView, CookingStepProps } from '../cookingViewProps.js';

afterEach(() => {
    cleanup();
    viewport.side = 0;
    hyphenation.clear();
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

/** The step with a focus line that moves on at a press, as a tick moves it. */
const Ticking: FC = () => {
    const [text, setText] = useState('Stir.');

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setText('Serve.');
                }}
            >
                tick
            </button>
            <CookingStep label="Step 2 of 4" track={{ total: 4, position: 2 }} focus={line(text)} then={[]} />
        </>
    );
};

/** The step, drawn again on a press, as a change of window width draws it. */
const Redrawn: FC<Pick<CookingStepProps, 'upNext'>> = ({ upNext }) => {
    const [drawn, setDrawn] = useState(0);

    return (
        <>
            <button
                type="button"
                onClick={() => {
                    setDrawn(drawn + 1);
                }}
            >
                redraw
            </button>
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                focus={line('Add Worcestershire.')}
                then={[]}
                upNext={upNext}
            />
        </>
    );
};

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

// Each pair is one length spelled twice: the number the fit subtracts, and the token the screen draws.
describe('the native row lengths', () => {
    it.each([STEP_GUTTER, LINE_GAP])('$token draws the length the row width subtracts', ({ px, token }) => {
        expect(px).toBe(spacing[Number(token.slice(1)) as keyof typeof spacing]);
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

    // Designer R2.8: native reads the column at the stepped-down size, so this focus line keeps its indent.
    it('hangs a focus line whose long word fits the column once it steps down', () => {
        draw('Die Schwarzwälderkirschtorte servieren.', 328, 1);

        expect(isInline('Die Schwarzwälderkirschtorte servieren.')).toBe(false);
        expect(textOf('Die Schwarzwälderkirschtorte servieren.').textContent).not.toContain(SHY);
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

    // iOS takes a paragraph's line height from its first character, so the row's text cannot open with the view. With
    // that character, Android was seen to draw no hyphen.
    it.each([
        ['ios', '\u200b'],
        ['android', ''],
    ] as const)('opens an inline line on %s with "%s" before the spacer', (os, opening) => {
        const platform = Platform.OS;
        Platform.OS = os;
        onTestFinished(() => {
            Platform.OS = platform;
        });
        draw('Add Worcestershire.', 328, 2);

        const drawn = textOf(`${opening}Add Worcestershire.`);

        expect(drawn.firstElementChild).not.toBeNull();
        expect(drawn.firstChild instanceof HTMLElement).toBe(opening === '');
    });

    it('fits to the row the side safe areas leave', () => {
        // One side of 12 would leave 346, which holds the 341 wide word; both leave 334, which does not.
        viewport.side = 12;
        draw('temperature.', 358, 2);

        expect(getComputedStyle(textOf('temperature.')).fontSize).toBe('36px');
    });

    // A screen reader on the row keeps its place when a rotation or a text size change moves the box.
    it('keeps the same checkbox when the row gives up its hanging indent', () => {
        viewport.width = 390;
        renderWithTamagui(<Redrawn />, 'light', 1);
        const before = screen.getByRole('checkbox');
        expect(isInline('Add Worcestershire.')).toBe(false);

        viewport.width = 200;
        fireEvent.click(screen.getByText('redraw'));

        expect(isInline('Add Worcestershire.')).toBe(true);
        expect(screen.getByRole('checkbox')).toBe(before);
    });

    it('moves the screen-reader cursor to the focus line when the screen asks, and says it has', () => {
        const onFocusHandled = vi.fn();
        renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                focus={line('Stir.')}
                then={[line('Serve.')]}
                focusRequested
                onFocusHandled={onFocusHandled}
            />,
            'light',
        );

        expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledExactlyOnceWith(
            screen.getByRole('checkbox', { name: 'Stir.' }),
            'focus',
        );
        expect(onFocusHandled).toHaveBeenCalledOnce();
    });

    // The screen-reader request after a tick goes to a mounted node, not to one that replaces it.
    it('keeps the same checkbox when the focus moves to the next line', () => {
        renderWithTamagui(<Ticking />, 'light');
        const before = screen.getByRole('checkbox', { name: 'Stir.' });

        fireEvent.click(screen.getByText('tick'));

        expect(screen.getByRole('checkbox', { name: 'Serve.' })).toBe(before);
    });

    it('keeps an Up next line mounted when the window changes how its words break', () => {
        const word = 'Die Schwarzwälderkirschtorte.';
        viewport.width = 360;
        renderWithTamagui(<Redrawn upNext={{ overline: 'Up next', lead: 'Serve.', rest: [word] }} />, 'light', 2);
        const before = textOf(word);
        expect(before.textContent).toContain(SHY);

        viewport.width = 1000;
        fireEvent.click(screen.getByText('redraw'));

        expect(textOf(word).textContent).not.toContain(SHY);
        expect(textOf(word)).toBe(before);
    });

    it.each([
        ['hanging', 390, false, 'ink'],
        ['hanging', 390, true, 'inkMuted'],
        ['inline', 200, false, 'ink'],
        ['inline', 200, true, 'inkMuted'],
    ] as const)('draws the words of a %s row %i wide, ticked %s, in %s', (layout, width, checked, colour) => {
        viewport.width = width;
        renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                focus={{ ...line('Add Worcestershire.'), checked }}
                then={[]}
            />,
            'light',
        );

        expect(isInline('Add Worcestershire.')).toBe(layout === 'inline');
        expect(resolvedColour(textOf('Add Worcestershire.'), 'color')).toBe(rgb(rolesFor('light')[colour]));
    });

    it('holds the step 16 in from each side', () => {
        draw('Stir.', 358, 1);
        const region = screen.getByRole('region', { name: 'Step 2 of 4' });

        expect(resolvedStyle(region, 'paddingLeft')).toBe('16px');
        expect(resolvedStyle(region, 'paddingRight')).toBe('16px');
    });

    // At 2x the word is wider than half the row, so a row width divided by the scale would step the line down.
    it('scales the words once, never the row width as well', () => {
        draw('Add Worcestershire.', 600, 2);

        expect(getComputedStyle(textOf('Add Worcestershire.')).fontSize).toBe('56px');
        expect(isInline('Add Worcestershire.')).toBe(false);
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
        expect(getComputedStyle(textOf('Die Schwarzwälderkirschtorte.')).fontSize).toBe('36px');
    });

    it.each([
        ['a hanging row', 390],
        ['an inline row', 200],
    ])('leaves Android hyphenation alone in %s with no soft hyphen', (_, width) => {
        viewport.width = width;
        renderWithTamagui(
            <CookingStep label="Step 2 of 4" track={{ total: 4, position: 2 }} focus={line('Stir.')} then={[]} />,
            'light',
        );

        expect(hyphenation.has('Stir.')).toBe(true);
        expect(hyphenation.get('Stir.')).toBeUndefined();
    });

    it('asks Android to draw the hyphen on an inline row and on both Up next texts that hold one', () => {
        const lead = 'Die Schwarzwälderkirschtorte.';
        const rest = 'Mehr Schwarzwälderkirschtorte.';
        const focus = 'Eine Schwarzwälderkirschtorte.';
        viewport.width = 232;
        renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                focus={line(focus)}
                then={[]}
                upNext={{ overline: 'Up next', lead, rest: [rest, 'Serve.'] }}
            />,
            'light',
            2,
        );

        expect(hyphenation.has('Serve.')).toBe(true);
        expect([focus, lead, rest, 'Serve.'].map((words) => hyphenation.get(words))).toEqual([
            'normal',
            'normal',
            'normal',
            undefined,
        ]);
    });

    it('leaves Android hyphenation alone on an Up next lead with no soft hyphen', () => {
        renderWithTamagui(
            <CookingStep
                label="Step 2 of 4"
                track={{ total: 4, position: 2 }}
                then={[]}
                upNext={{ overline: 'Up next', lead: 'Drain.', rest: [] }}
            />,
            'light',
        );

        expect(hyphenation.has('Drain.')).toBe(true);
        expect(hyphenation.get('Drain.')).toBeUndefined();
    });
});
