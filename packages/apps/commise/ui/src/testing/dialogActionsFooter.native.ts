/**
 * @module @commise/ui/testing/dialog-actions-footer (native) — what a native test does to a footer built on
 * `DialogActions`: find its row, report a measured width the way react-native-web's observer would, and read the
 * buttons' order. The caller turns on fake timers, because the layout event is throttled.
 *
 * Test-only.
 */
import { act, cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DialogActionsShares, DialogActionsSideBySideFrom } from '../dialogActions/props.js';
import { reportResize, resizeObserver } from './resizeObserver.js';
import { pressFrameOf, resolvedStyle } from './tamaguiTesting.native.js';

/**
 * The row a footer's buttons sit in: the nearest ancestor above the buttons laid out as `DialogActions` lays its row
 * (`row` side by side, `column-reverse` stacked). The footer's share mode is checked against where the buttons sit:
 * `equal` puts each button in a share inside the row, `content` puts it directly in the row.
 *
 * @param frame - The press frame of any button in the footer (`pressFrameOf`).
 * @param shares - How the footer is meant to share its row.
 * @throws Error when the control is not in a DialogActions footer, or sits at a depth its share mode does not allow.
 */
export function nativeFooterRow(frame: HTMLElement, shares: DialogActionsShares): HTMLElement {
    for (let at = frame.parentElement; at !== null; at = at.parentElement) {
        if (['row', 'column-reverse'].includes(resolvedStyle(at, 'flexDirection'))) {
            const expected = shares === 'equal' ? frame.parentElement?.parentElement : frame.parentElement;

            if (at !== expected) {
                throw new Error(
                    `The footer is not laid out with ${shares} shares: the buttons sit at the wrong depth.`,
                );
            }

            return at;
        }
    }

    throw new Error('The control is not inside a DialogActions footer.');
}

/**
 * Report `width` as the row's measured width and let the throttled layout event land.
 *
 * @sideEffect Defines the row's offset sizes and runs the pending fake timers.
 */
function layOutFooter(row: HTMLElement, width: number): void {
    Object.defineProperty(row, 'offsetWidth', { value: width, configurable: true });
    Object.defineProperty(row, 'offsetHeight', { value: 100, configurable: true });
    act(() => {
        reportResize([row]);
    });
    act(() => {
        vi.runOnlyPendingTimers();
    });
}

/** The text of every button inside the row, in DOM order. */
export const footerOrder = (row: HTMLElement): readonly string[] =>
    within(row)
        .getAllByRole('button')
        .map((button) => button.textContent.trim());

/**
 * Assert a footer stacks one point below its threshold and sits in a row at it, with its buttons in source order. Text
 * scale 1.
 *
 * @sideEffect Lays the row out twice.
 */
export function expectNativeFooter(
    row: HTMLElement,
    sideBySideFrom: DialogActionsSideBySideFrom,
    order: readonly string[],
): void {
    layOutFooter(row, sideBySideFrom - 1);
    expect(resolvedStyle(row, 'flexDirection')).toBe('column-reverse');
    layOutFooter(row, sideBySideFrom);
    expect(resolvedStyle(row, 'flexDirection')).toBe('row');
    expect(footerOrder(row)).toStrictEqual(order);
}

/**
 * Assert a footer rendered at font scale 2 still stacks in a box at its threshold, because the threshold scales with
 * the text. The caller renders at scale 2.
 *
 * @sideEffect Lays the row out.
 */
export function expectNativeFooterStacksAtLargestText(
    row: HTMLElement,
    sideBySideFrom: DialogActionsSideBySideFrom,
): void {
    layOutFooter(row, sideBySideFrom);
    expect(resolvedStyle(row, 'flexDirection')).toBe('column-reverse');
}

/** One footer under test: how to draw it, what it holds and the layout it was designed with. */
interface NativeFooterCase {
    /** The describe title. */
    readonly name: string;
    /** The threshold and shares the footer ships with. */
    readonly layout: { readonly sideBySideFrom: DialogActionsSideBySideFrom; readonly shares: DialogActionsShares };
    /** The buttons in source order. */
    readonly order: readonly string[];
    /** Draw the footer's host at a font scale, with the switches that show the whole pair on. */
    readonly renderAt: (textScale: 1 | 2) => void;
}

/**
 * The native footer's shared checks: stacked one point below the threshold, a row at it, the buttons in source order,
 * and stacked again at the largest text in a box at the threshold. Turns on fake timers for its own tests.
 *
 * @sideEffect Registers vitest hooks and tests.
 */
export function describeNativeFooter({ name, layout, order, renderAt }: NativeFooterCase): void {
    const rowOf = (): HTMLElement =>
        nativeFooterRow(pressFrameOf(screen.getByRole('button', { name: order[0] ?? '' })), layout.shares);

    describe(`${name} footer on DialogActions (native)`, () => {
        beforeEach(() => {
            vi.useFakeTimers();
        });

        afterEach(() => {
            cleanup();
            vi.useRealTimers();
            resizeObserver.observed.clear();
        });

        it(`stacks below ${String(layout.sideBySideFrom)}, sits in a row at it, and keeps source order`, () => {
            renderAt(1);

            expectNativeFooter(rowOf(), layout.sideBySideFrom, order);
        });

        it('stacks a box at the threshold at the largest text (scale 2)', () => {
            renderAt(2);

            expectNativeFooterStacksAtLargestText(rowOf(), layout.sideBySideFrom);
        });
    });
}
