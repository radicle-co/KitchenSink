// @vitest-environment jsdom
/**
 * A refused Done, through the real page `ScrollHost`, the real sheet and the real Amount field (003A U12-C1). The cook
 * types an amount that cannot be read and taps Done: the sheet stays open, the keyboard goes down, the screen-reader
 * cursor lands on the Amount field (never `.focus()`), and "Check the amount" is drawn. This is also the proof that the
 * page's `FieldTargetContext` reaches a field inside the sheet: if it did not, the cursor would never move.
 *
 * jsdom has no layout, so the sheet's scroller reports its own visible area and the field's measured place is scripted
 * (`measureField.native.ts`). The unit rows of each part are `ingredientRowView.test.ts` and `BottomSheetPanelTarget`.
 */
import { dialogTitled } from '@commise/test-utils';
import { BackInterceptProvider } from '@commise/ui/back-intercept';
import { recordedTextInputs } from '@commise/ui/testing/record-text-inputs';
import { render as renderBare } from '@commise/ui/testing/tamagui';
import { ScrollHost } from '@commise/ui/scroll-host';
import { act, cleanup, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { FoodResolutionStatus } from '@kitchensink/recipe-core';
import { useState, type FC, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seam = vi.hoisted(() => ({ scroll: undefined as { onLayout?: (event: never) => void } | undefined }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { createElement, forwardRef, useEffect, useImperativeHandle } = await import('react');

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        // The sheet's scroller: it reports the visible area the way a device does, once a test asks.
        ScrollView: forwardRef<unknown, Record<string, unknown>>((props, ref) => {
            useEffect(() => {
                seam.scroll = props;
            });
            useImperativeHandle(ref, () => ({ scrollTo: vi.fn(), getNativeScrollRef: () => null }));

            return createElement(actual.ScrollView, props);
        }),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('@commise/ui/text-input', async (importOriginal) => {
    const { recordingTextInputModule } = await import('@commise/ui/testing/record-text-inputs');

    return recordingTextInputModule(await importOriginal<typeof import('@commise/ui/text-input')>());
});
vi.mock('../../layout/useMainContainerClass.native.js', () => ({ useMainContainerClass: () => 'narrow' }));
vi.mock('../../layout/useMainContainerWidth.native.js', () => ({ useMainContainerWidth: () => 390 }));
vi.mock('../../hooks/ingredientSuggestionSource.js', () => ({
    useIngredientSuggestionSource: () => ({
        read: { kind: 'asking', resumed: false, answer: { database: undefined, sources: [], complete: false } },
        refetch: () => undefined,
    }),
}));

import { RecipeIngredientsFields } from '../RecipeIngredientsFields.native.js';
import { recipeFormMessages } from '../messages.js';
import { applyDraftAction } from '../props.js';
import { defaultRecipeFormValues, type RecipeFormValues } from '../values.js';
import { makeIngredientNutrition, makeLookupRetry, withLineKeys } from '../../__fixtures__/index.js';
import { useFakeRowEditor } from '../../__fixtures__/useFakeRowEditor.js';

const en = recipeFormMessages.en;
const RICE = {
    ingredientId: 'ing_1',
    foodId: 'food_rice',
    name: 'Arborio rice',
    quantity: 300,
    unit: 'g',
    isUserEntered: false,
    resolutionStatus: FoodResolutionStatus.RESOLVED,
} as const;

const Page: FC<{ readonly high?: number }> = ({ high }) => {
    const [values, setValues] = useState<RecipeFormValues>(() => ({
        ...defaultRecipeFormValues(),
        ingredients: withLineKeys([high === undefined ? RICE : { ...RICE, quantityHigh: high }]),
    }));
    const rowEditor = useFakeRowEditor(values.ingredients, {
        editor: {
            dispatch: (action) => {
                setValues((current) => applyDraftAction(current, action));
            },
        },
    });

    return (
        <ScrollHost sections={['ingredients']}>
            {() => (
                <RecipeIngredientsFields
                    values={values}
                    onChange={setValues}
                    nutrition={makeIngredientNutrition()}
                    lookupRetry={makeLookupRetry()}
                    rowEditor={rowEditor}
                />
            )}
        </ScrollHost>
    );
};

const dismiss = vi.spyOn(Keyboard, 'dismiss');

beforeEach(() => {
    seam.scroll = undefined;
    dismiss.mockClear();
});
afterEach(() => {
    cleanup();
    recordedTextInputs.clear();
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

const wrapper: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <BackInterceptProvider onUnhandled={() => false}>{children}</BackInterceptProvider>
);

/** Open the sheet, type `text` into the field `label` with the keyboard up, lay the scroller out, and tap Done. */
async function refuseWith(page: ReactElement, edit: string, label: string, text: string) {
    renderBare(page, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: edit }));
    const sheet = dialogTitled('Arborio rice');
    const field = within(sheet).getByLabelText(label);

    // The cook is typing in the field: the keyboard is up.
    field.focus();
    fireEvent.change(field, { target: { value: text } });
    await act(async () => {
        seam.scroll?.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 400 } } } as never);
        await Promise.resolve();
    });
    const focusAgain = vi.spyOn(field, 'focus');
    dismiss.mockClear();

    await act(async () => {
        fireEvent.click(within(sheet).getByRole('button', { name: en.rowDone }));
        await Promise.resolve();
    });

    return { sheet, field, focusAgain };
}

describe('a refused Done in the ingredient sheet (native, real host and sheet)', () => {
    it('keeps the sheet open, puts the keyboard away, moves the cursor to the Amount field and draws the note', async () => {
        const { sheet, field, focusAgain } = await refuseWith(
            <Page />,
            'Edit 300 g Arborio rice',
            en.rowAmountLabel,
            '1.2.3',
        );

        expect(dialogTitled('Arborio rice')).toBe(sheet);
        expect(dismiss).toHaveBeenCalledOnce();
        expect(focusAgain).not.toHaveBeenCalled();
        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent)).toHaveBeenCalledWith(field, 'focus');
        expect(within(sheet).getByText(en.rowAmountInvalid)).toBeTruthy();
    });

    it('lets the cook correct a refused amount: the next Done closes the sheet and the line holds the new amount', async () => {
        const { sheet, field } = await refuseWith(<Page />, 'Edit 300 g Arborio rice', en.rowAmountLabel, '1.2.3');

        fireEvent.change(field, { target: { value: '2' } });
        await act(async () => {
            fireEvent.click(within(sheet).getByRole('button', { name: en.rowDone }));
            await Promise.resolve();
        });

        expect(screen.queryByRole('dialog', { name: 'Arborio rice' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Edit 2 g Arborio rice' })).toBeTruthy();
    });

    it('moves the cursor to the UPPER bound when only it cannot be read', async () => {
        const { field } = await refuseWith(
            <Page high={400} />,
            'Edit 300–400 g Arborio rice',
            en.rowAmountHighLabel,
            '3 ish',
        );

        expect(dismiss).toHaveBeenCalledOnce();
        expect(vi.mocked(AccessibilityInfo.sendAccessibilityEvent)).toHaveBeenCalledWith(field, 'focus');
    });
});
