import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { DialogActions } from '../DialogActions.js';
import { dialogActionRowOnlyClass, dialogActionsRowClass, dialogActionSlotClass } from '../dialogActionsClass.js';

afterEach(cleanup);

const tokensOf = (element: Element): string[] => (element.getAttribute('class') ?? '').split(/\s+/u).filter(Boolean);

const pair = (
    <>
        <button type="button">Keep</button>
        <button type="button">Do it</button>
    </>
);

/**
 * `DialogActions` (web): the one layout rule for a dialog or sheet's action row. jsdom evaluates no container query, so
 * the tests pin the literal classes the stylesheet answers to (Tailwind reads them as literals), and the order the
 * buttons are in the DOM, which is the focus order.
 */
describe('DialogActions (web)', () => {
    it('stacks the buttons, the main action on top, until the row is wide enough', () => {
        render(<DialogActions sideBySideFrom={400}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        expect(tokensOf(row)).toContain('flex-col-reverse');
        expect(tokensOf(row)).not.toContain('flex-row');
    });

    it('sets them side by side from 400, end-aligned', () => {
        render(<DialogActions sideBySideFrom={400}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        expect(tokensOf(row)).toEqual(
            expect.arrayContaining(['@[25rem]/dialog:flex-row', '@[25rem]/dialog:justify-end']),
        );
    });

    it('sets them side by side from 600, and from nowhere else', () => {
        render(<DialogActions sideBySideFrom={600}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;
        const classes = tokensOf(row);

        expect(classes).toEqual(
            expect.arrayContaining(['@[37.5rem]/dialog:flex-row', '@[37.5rem]/dialog:justify-end']),
        );
        expect(classes.some((token) => token.includes('25rem'))).toBe(false);
    });

    it('measures its own box: the wrapper is the named container and the row is its child', () => {
        render(<DialogActions sideBySideFrom={400}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        expect(tokensOf(row.parentElement as HTMLElement)).toEqual(
            expect.arrayContaining(['@container/dialog', 'w-full']),
        );
    });

    it('keeps the buttons in source order, dismiss first, so focus order does not depend on the layout', () => {
        render(<DialogActions sideBySideFrom={600}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        expect([...row.querySelectorAll('button')].map((button) => button.textContent)).toStrictEqual([
            'Keep',
            'Do it',
        ]);
    });

    it('never fixes the width with nowrap', () => {
        render(<DialogActions sideBySideFrom={600}>{pair}</DialogActions>);

        const row = screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

        expect(tokensOf(row)).not.toContain('flex-nowrap');
        expect(tokensOf(row)).not.toContain('whitespace-nowrap');
    });
});

describe('DialogActions (web) — 440', () => {
    it('sets them side by side from 440, and from nowhere else', () => {
        render(<DialogActions sideBySideFrom={440}>{pair}</DialogActions>);

        const classes = tokensOf(screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement);

        expect(classes).toEqual(
            expect.arrayContaining(['@[27.5rem]/dialog:flex-row', '@[27.5rem]/dialog:justify-end']),
        );
        expect(classes.some((token) => token.includes('25rem') || token.includes('37.5rem'))).toBe(false);
    });
});

describe('dialogActionSlotClass', () => {
    it('fills the stacked row at 440 too', () => {
        expect(dialogActionSlotClass(440)).toBe('w-full @[27.5rem]/dialog:w-auto');
    });

    it('fills the stacked row and returns to its own width at the same threshold the row uses', () => {
        expect(dialogActionSlotClass(400)).toBe('w-full @[25rem]/dialog:w-auto');
        expect(dialogActionSlotClass(600)).toBe('w-full @[37.5rem]/dialog:w-auto');
    });
});

describe('dialogActionRowOnlyClass', () => {
    it.each([
        [400, 'hidden @[25rem]/dialog:block'],
        [440, 'hidden @[27.5rem]/dialog:block'],
        [600, 'hidden @[37.5rem]/dialog:block'],
    ] as const)('shows a slot only from the same container width the row at %i uses', (threshold, expected) => {
        expect(dialogActionRowOnlyClass(threshold)).toBe(expected);
    });

    it('names the same container width as the row it belongs to', () => {
        for (const threshold of [400, 440, 600] as const) {
            const breakpoint = /@\[[^\]]+\]\/dialog/u.exec(dialogActionsRowClass(threshold))?.[0];

            expect(breakpoint).toBeDefined();
            expect(dialogActionRowOnlyClass(threshold)).toContain(breakpoint);
        }
    });
});

describe('DialogActions (web) — equal shares and the scrollbar marker', () => {
    const rowOf = (): HTMLElement => screen.getByRole('button', { name: 'Keep' }).parentElement as HTMLElement;

    it("renders exactly the default classes for shares='content' (R6)", () => {
        const { rerender } = render(<DialogActions sideBySideFrom={400}>{pair}</DialogActions>);
        const base = rowOf().className;

        rerender(
            <DialogActions sideBySideFrom={400} shares="content">
                {pair}
            </DialogActions>,
        );

        expect(rowOf().className).toBe(base);
        expect(base).not.toContain('flex-1');
    });

    it.each([
        [400, '25rem'],
        [440, '27.5rem'],
        [600, '37.5rem'],
    ] as const)('gives each child an equal share from %i, at that threshold only', (from, rem) => {
        render(
            <DialogActions sideBySideFrom={from} shares="equal">
                {pair}
            </DialogActions>,
        );
        const classes = tokensOf(rowOf());

        expect(classes).toEqual(
            expect.arrayContaining([
                `@[${rem}]/dialog:*:flex-1`,
                `@[${rem}]/dialog:*:basis-0`,
                `@[${rem}]/dialog:*:min-w-0`,
            ]),
        );
        expect(classes.filter((token) => token.includes('*:')).every((token) => token.includes(rem))).toBe(true);
    });

    it('keeps the buttons in source order with equal shares', () => {
        render(
            <DialogActions sideBySideFrom={400} shares="equal">
                {pair}
            </DialogActions>,
        );

        expect([...rowOf().querySelectorAll('button')].map((button) => button.textContent)).toStrictEqual([
            'Keep',
            'Do it',
        ]);
    });

    it('marks its wrapper, so a scroll region can tell it holds a row', () => {
        render(<DialogActions sideBySideFrom={400}>{pair}</DialogActions>);

        expect((rowOf().parentElement as HTMLElement).hasAttribute('data-dialog-actions')).toBe(true);
    });
});
