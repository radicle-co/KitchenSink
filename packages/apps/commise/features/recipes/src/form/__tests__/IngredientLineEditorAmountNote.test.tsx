/**
 * U12-C1 (web twin of the native test): the amount note is the next sibling after the Amount and Unit group, so it is
 * never two controls below the field, and the field keeps `aria-describedby` to it.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeRowLineEditorView } from '../../__fixtures__/rowLineEditorView.js';
import { IngredientLineEditor } from '../IngredientLineEditor.js';
import { recipeFormMessages } from '../messages.js';

afterEach(cleanup);

const m = recipeFormMessages.en;
const refused = makeRowLineEditorView({
    amountInvalid: true,
    amountNote: { id: 'amount-note', text: m.rowAmountInvalid },
    describedBy: { ...makeRowLineEditorView().describedBy, quantity: 'amount-note' },
});

const follows = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('IngredientLineEditor (web) — the amount note', () => {
    it('draws the note as visible text', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);

        expect(screen.getByText(m.rowAmountInvalid)).toBeTruthy();
    });

    it('draws no note while the amount is readable', () => {
        render(<IngredientLineEditor view={makeRowLineEditorView()} index={0} m={m} details={null} />);

        expect(screen.queryByText(m.rowAmountInvalid)).toBeNull();
    });

    it('places a drawn note after the Unit control, before Preparation and outside the Amount column', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);
        const note = screen.getByText(m.rowAmountInvalid);
        const unit = screen.getByRole('combobox', { name: m.rowUnitLabel });
        const prep = screen.getByText(m.rowPrepLabel);
        const amountColumn = screen.getByText(m.rowAmountLabel).parentElement as HTMLElement;

        expect(follows(unit, note) && follows(note, prep) && !amountColumn.contains(note)).toBe(true);
    });

    // The group is the Amount+Unit line with the note under it. Preparation sits beside it, never inside it, so the
    // note is never pushed below Preparation and the inline panel keeps main's height.
    it('keeps the note in one group with the Amount and Unit line, and Preparation outside that group', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);
        const note = screen.getByText(m.rowAmountInvalid);
        const unit = screen.getByRole('combobox', { name: m.rowUnitLabel });
        const prep = screen.getByText(m.rowPrepLabel);
        let group: HTMLElement | null = note.parentElement;

        while (group !== null && !group.contains(unit)) {
            group = group.parentElement;
        }

        expect(group).not.toBeNull();
        expect(group?.contains(prep)).toBe(false);
    });

    it('keeps the Amount field described by the note', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);

        expect(screen.getByRole('textbox', { name: m.rowAmountLabel }).getAttribute('aria-describedby')).toBe(
            'amount-note',
        );
    });
});
