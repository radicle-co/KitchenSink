/**
 * The native line row: ONE checkbox per line, named by the line's own text, with the box
 * drawn by the design system's glyph. The focus line is set in the focus role and every other line in the "Then" role,
 * so a swap of either role fails here, not on a device. Props are the shared contract's (`cookingViewProps.ts`): every
 * case kept, rewritten from the old `text`/`ticked`/`then` props.
 */
import { nativeTokens } from '@commise/ui/native';
import { PRESS_SCALE } from '@commise/ui/press-scale';
import { withPlatformOs } from '@commise/ui/testing/platform-os';
import { ARIA_HIDDEN_CONTENT, pressScaleOf, render, resolvedStyle } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const press = vi.hoisted(() => ({ pressed: false }));

// react-native-web's Pressable does not toggle `pressed` from jsdom events, so a held row is the house stand-in. It renders
// the real Pressable whenever nothing is pressed, so every other case here runs on the real one.
vi.mock('react-native', async (importOriginal) => {
    const { pressedPressable } = await import('@commise/ui/testing/pressed-pressable');
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, Pressable: pressedPressable(actual, () => press.pressed) };
});

import { CookingLineRow as HangingLayout, type CookingLineLayoutProps } from '../CookingLineRow.native.js';
import { CookingLineRowInline as InlineLayout } from '../CookingLineRowInline.native.js';
import { LineCheckbox, type LineCheckboxProps } from '../LineCheckbox.native.js';
import { LINE_TYPE } from '../focusLineType.js';
import type { CookingLineView } from '../cookingViewProps.js';
import { glyphCount } from '@commise/ui/testing/button-pill';
import { tallestMinHeight } from './utils/buttonPill.js';

const user = userEvent.setup({ delay: null });

/** A layout inside its checkbox, as `CookingStep` composes a row. */
const rowOf = (Layout: FC<CookingLineLayoutProps>) => {
    const Row: FC<Pick<LineCheckboxProps, 'line'> & Omit<CookingLineLayoutProps, 'checked'>> = ({ line, ...drawn }) => (
        <LineCheckbox line={line}>
            <Layout checked={line.checked} {...drawn} />
        </LineCheckbox>
    );

    return Row;
};

const CookingLineRow = rowOf(HangingLayout);
const CookingLineRowInline = rowOf(InlineLayout);

interface Face {
    readonly fontFamily: string;
}

/** A role's face, read at the regular class when the role has one style per container class. */
function faceOf(style: Face | { readonly regular: Face }): string {
    return 'regular' in style ? style.regular.fontFamily : style.fontFamily;
}

afterEach(() => {
    cleanup();
    press.pressed = false;
});

const LINE = 'Heat 1.5 tbsp. oil in a wide pan.';

/** The line as the contract hands it (`CookingLineView`). */
const lineOf = (checked: boolean, onToggle: () => void): CookingLineView => ({
    key: '0',
    text: LINE,
    checked,
    onToggle,
});

/** How `CookingStep` draws a line that needs no fitting: in its emphasis's role, with the line's own words. */
const fitted = (emphasis: 'focus' | 'other') => ({ typeRole: LINE_TYPE[emphasis].nativeTypeRole, drawnText: LINE });

describe('CookingLineRow (native)', () => {
    // A held row answers the touch the way every house control does: it shrinks, keeping its checkbox role and state.
    it('shrinks while it is held, like every house control, still a checkbox with its state', () => {
        press.pressed = true;
        render(<CookingLineRow line={lineOf(true, vi.fn())} {...fitted('other')} />);

        const row = screen.getByRole('checkbox', { name: LINE });

        expect(pressScaleOf(row)).toBe(String(PRESS_SCALE));
        expect(row.getAttribute('aria-checked')).toBe('true');
    });

    it('is one checkbox named by the line text, reporting its state', () => {
        render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('focus')} />);

        const row = screen.getByRole('checkbox', { name: LINE });

        expect(row.getAttribute('aria-checked')).toBe('false');
        expect(row.textContent).toBe(LINE);
    });

    it('reports ticked', () => {
        render(<CookingLineRow line={lineOf(true, vi.fn())} {...fitted('other')} />);

        expect(screen.getByRole('checkbox', { name: LINE }).getAttribute('aria-checked')).toBe('true');
    });

    // The box and the muted text are what a sighted cook sees of a tick: the check glyph is drawn only when ticked, and the
    // text turns from ink to muted ink. A leaf that hard-codes `checked` on the glyph, or on the colour, fails here.
    it('draws the check and mutes the text only when the line is ticked', () => {
        const { unmount } = render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('other')} />);
        const open = screen.getByRole('checkbox', { name: LINE });
        const openColour = getComputedStyle(screen.getByText(LINE)).color;

        expect(glyphCount(open)).toBe(0);
        unmount();

        render(<CookingLineRow line={lineOf(true, vi.fn())} {...fitted('other')} />);
        const done = screen.getByRole('checkbox', { name: LINE });

        expect(glyphCount(done)).toBe(1);
        expect(getComputedStyle(screen.getByText(LINE)).color).not.toBe(openColour);
    });

    it('toggles on a press of the row and of its text', async () => {
        const onToggle = vi.fn();
        render(<CookingLineRow line={lineOf(false, onToggle)} {...fitted('other')} />);

        await user.click(screen.getByRole('checkbox', { name: LINE }));
        await user.click(screen.getByText(LINE));

        expect(onToggle).toHaveBeenCalledTimes(2);
    });

    // The expected face is read from the `readingLarge` token itself, not from `FOCUS_LINE_TYPE`: moving the seam and this
    // test together must still fail. `getByText` returns the innermost element that holds the line's text, which is the
    // one whose own face counts (a nested Text inherits from a parent Text, so a parent in the display face is the risk).
    it('sets the focus line in the face of the readingLarge role', () => {
        const face = faceOf(nativeTokens.type.readingLarge);
        render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('focus')} />);

        expect(getComputedStyle(screen.getByText(LINE)).fontFamily).toBe(face);
    });

    // The focus line is 28, pinned as a number rather than a role so a role change that moves its size fails here; every
    // other line is the readingBody role.
    it('sets the focus line at 28 and every other line in readingBody', () => {
        const { unmount } = render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('focus')} />);

        expect(getComputedStyle(screen.getByText(LINE)).fontSize).toBe('28px');
        unmount();

        render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('other')} />);

        expect(getComputedStyle(screen.getByText(LINE)).fontSize).toBe(
            `${String(nativeTokens.type.readingBody.fontSize)}px`,
        );
    });

    it.each([
        ['ios', '44px'],
        ['android', '48px'],
    ] as const)('is at least the platform touch floor tall on %s', (os, height) => {
        withPlatformOs(os, () => {
            render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted('other')} />);

            // The row is a Pressable around the laid-out row, so the floor is the least height it holds anywhere.
            expect(`${String(tallestMinHeight(screen.getByRole('checkbox', { name: LINE })))}px`).toBe(height);
        });
    });

    // The glyph owns its slot and its size by the role of the line it labels, so the row passes that role and adds no
    // slot of its own: a 28 pt focus line draws a 22 box in a 36 slot, and a body line an 18 box in a 28 slot.
    it.each([
        ['focus', '22px', '36px'],
        ['other', '18px', '28px'],
    ] as const)('draws the box and slot of the %s line by the role of its text', (emphasis, box, slot) => {
        const { container } = render(<CookingLineRow line={lineOf(false, vi.fn())} {...fitted(emphasis)} />);
        const drawn = container.querySelector(ARIA_HIDDEN_CONTENT);
        const glyphSlot = drawn?.parentElement;

        if (!drawn || !glyphSlot) {
            throw new Error('The row draws no check box.');
        }

        expect(resolvedStyle(drawn, 'width')).toBe(box);
        expect(resolvedStyle(glyphSlot, 'height')).toBe(slot);
    });
});

// CL-651: the words drawn may carry soft hyphens and be a step smaller; the name is always the line itself.
describe('CookingLineRow (native), fitted', () => {
    it.each([
        ['hanging', CookingLineRow],
        ['inline', CookingLineRowInline],
    ] as const)('draws the %s row in the role and words it is handed, named by the line alone', (_, Row) => {
        render(
            <Row
                line={lineOf(false, vi.fn())}
                typeRole="readingBody"
                drawnText={'Heat 1.5 tbsp. oil in a wi\u00adde pan.'}
            />,
        );

        expect(screen.getByRole('checkbox', { name: LINE }).textContent).toContain('\u00ad');
        expect(getComputedStyle(screen.getByText(/oil in a wi/)).fontSize).toBe('18px');
    });
});
