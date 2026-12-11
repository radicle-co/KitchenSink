/**
 * A Done refused for an unreadable amount asks the Amount field for focus (designer 2026-12-11): the lower bound's own
 * request, or the upper bound's when only it cannot be read, each acknowledged once the field has taken it.
 */
import { render } from '@commise/ui/testing/tamagui';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NO_FOCUS } from '../../common/controlFocus.js';
import { IngredientLineEditor } from '../IngredientLineEditor.native.js';
import { recipeFormMessages } from '../messages.js';
import type { RowLineEditorView } from '../ingredientRowView.js';

const m = recipeFormMessages.en;

afterEach(cleanup);

const base: RowLineEditorView = {
    title: 'Flour',
    closeLabel: 'Close',
    food: 'Flour',
    ids: {
        amount: 'amount-1',
        amountHigh: 'amountHigh-1',
        unit: 'unit-1',
        displayText: 'displayText-1',
        note: 'note-1',
        prep: 'prep-1',
    },
    amountLow: '2',
    amountHigh: '3',
    rangeShown: true,
    amountInvalid: false,
    amountNote: undefined,
    amountFocus: NO_FOCUS,
    amountHighFocus: NO_FOCUS,
    unit: 'cup',
    unitSuggestions: ['cup'],
    unitNote: undefined,
    displayText: '',
    displayTextPlaceholder: 'Flour',
    note: '',
    prep: '',
    describedBy: { quantity: undefined, quantityHigh: undefined, unit: undefined },
    detailsOffered: false,
    detailsOpen: false,
    onAmountLow: vi.fn(),
    onAmountHigh: vi.fn(),
    onAmountLowBlur: vi.fn(),
    onAmountHighBlur: vi.fn(),
    onAddRange: vi.fn(),
    onRemoveRange: vi.fn(),
    onUnit: vi.fn(),
    onPrep: vi.fn(),
    onDisplayText: vi.fn(),
    onNote: vi.fn(),
    onChangeFood: undefined,
    onToggleDetails: vi.fn(),
    onDone: vi.fn(),
    onCancel: vi.fn(),
};

describe('IngredientLineEditor (native) — a refused Done points at the Amount field', () => {
    it('takes the lower bound’s request and acknowledges it once', () => {
        const onHandled = vi.fn();

        render(
            <IngredientLineEditor
                view={{ ...base, amountFocus: { requested: true, onHandled } }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(onHandled).toHaveBeenCalledOnce();
    });

    it('takes the upper bound’s request on its own field', () => {
        const low = vi.fn();
        const high = vi.fn();

        render(
            <IngredientLineEditor
                view={{
                    ...base,
                    amountFocus: { requested: false, onHandled: low },
                    amountHighFocus: { requested: true, onHandled: high },
                }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(high).toHaveBeenCalledOnce();
        expect(low).not.toHaveBeenCalled();
    });

    it('takes nothing when no request stands', () => {
        const onHandled = vi.fn();

        render(
            <IngredientLineEditor
                view={{ ...base, amountFocus: { requested: false, onHandled } }}
                index={0}
                m={m}
                details={null}
            />,
        );

        expect(onHandled).not.toHaveBeenCalled();
    });
});
