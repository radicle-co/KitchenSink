/**
 * @module @commise/ui/testing/dialog-actions-footer — what a web test asserts about a footer built on `DialogActions`:
 * the row's classes are the recipe for its measured threshold and shares, and the buttons sit in the row in the order
 * the source gave them. jsdom evaluates no container query, so the layout itself is proved by `DialogActions`' own
 * tests and the designer's shots; this proves the footer is that primitive, with the numbers and the order it was
 * designed with.
 *
 * Test-only.
 */
import { expect } from 'vitest';

import { dialogActionsRowClass } from '../dialogActions/dialogActionsClass.js';
import type { DialogActionsShares, DialogActionsSideBySideFrom } from '../dialogActions/props.js';

/**
 * The flex row a footer's buttons sit in.
 *
 * @param control - Any control inside the footer.
 * @throws Error when the control is not inside a `DialogActions`.
 */
function footerRowOf(control: HTMLElement): HTMLElement {
    const row = control.closest('[data-dialog-actions]')?.firstElementChild;

    if (!(row instanceof HTMLElement)) {
        throw new Error('The control is not inside a DialogActions footer.');
    }

    return row;
}

/**
 * The slot a control occupies in its footer: the row's direct child that holds it.
 *
 * @param control - Any control inside the footer.
 * @throws Error when the control is not inside a `DialogActions`.
 */
export function rowSlotOf(control: HTMLElement): HTMLElement {
    const row = footerRowOf(control);
    const slot = Array.from(row.children).find((child) => child.contains(control));

    if (!(slot instanceof HTMLElement)) {
        throw new Error('The control is not in a slot of the footer row.');
    }

    return slot;
}

/**
 * Assert a footer is `DialogActions` at a threshold and shares, with its buttons in a given DOM order.
 *
 * @param control - Any button inside the footer.
 * @param layout - The threshold and shares the footer was designed with.
 * @param order - The buttons' text, first in the DOM first.
 */
export function expectWebFooter(
    control: HTMLElement,
    layout: { readonly sideBySideFrom: DialogActionsSideBySideFrom; readonly shares: DialogActionsShares },
    order: readonly string[],
): void {
    const row = footerRowOf(control);

    expect(row.className).toBe(dialogActionsRowClass(layout.sideBySideFrom, layout.shares));
    expect(Array.from(row.querySelectorAll('button')).map((button) => button.textContent.trim())).toStrictEqual(order);
}
