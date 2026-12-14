/**
 * U12-C1 (native): a refused Done keeps the editor open, and the reason is DRAWN beside the Amount field, not only
 * given as the field's accessibility hint. The note is the next sibling after the Amount and Unit group, so on a phone
 * it is never two controls below the field. The drawn text is found with `getByText`, which matches rendered text only,
 * never a hint or a label.
 */
import { render } from '@commise/ui/testing/tamagui';
import { recordedTextInputLabelled } from '@commise/ui/testing/record-text-inputs';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeRowLineEditorView } from '../../__fixtures__/rowLineEditorView.js';
import { IngredientLineEditor } from '../IngredientLineEditor.native.js';
import { recipeFormMessages } from '../messages.js';

// react-native-web drops `accessibilityHint`, so the fields are wrapped to record what a screen reader is given.
vi.mock('@commise/ui/text-input', async (importOriginal) => {
    const { recordingTextInputModule } = await import('@commise/ui/testing/record-text-inputs');

    return recordingTextInputModule(await importOriginal<typeof import('@commise/ui/text-input')>());
});

afterEach(cleanup);

const m = recipeFormMessages.en;
const refused = makeRowLineEditorView({
    amountInvalid: true,
    amountNote: { id: 'amount-note', text: m.rowAmountInvalid },
});

const follows = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('IngredientLineEditor (native) — the amount note', () => {
    it('draws the note as visible text', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);

        expect(screen.getByText(m.rowAmountInvalid)).toBeTruthy();
    });

    it('draws no note while the amount is readable', () => {
        render(<IngredientLineEditor view={makeRowLineEditorView()} index={0} m={m} details={null} />);

        expect(screen.queryByText(m.rowAmountInvalid)).toBeNull();
    });

    // The drawn note sits after the Unit control and before Preparation, outside the Amount column (absence is the row
    // above).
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

    // The device proof finds the note and the Amount label by id, never by their text (the hint and the field share
    // it).
    it('gives the drawn note and the Amount column their ids for the device proof', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);

        expect(screen.getByTestId('ingredientAmountNote').textContent).toBe(m.rowAmountInvalid);
        expect(screen.getByTestId('ingredientAmountColumn').contains(screen.getByText(m.rowAmountLabel))).toBe(true);
    });

    it('keeps the note as the Amount field accessibility hint', () => {
        render(<IngredientLineEditor view={refused} index={0} m={m} details={null} />);

        expect(recordedTextInputLabelled(m.rowAmountLabel).accessibilityHint).toBe(m.rowAmountInvalid);
    });
});
