/**
 * Component test, through the REAL native `Combobox`, the REAL `useIngredientRowEditor` and the real food client (only
 * `fetch` doubled), of the add field's search (the device check `recipeEditor` makes by hand, moved here by 901-C2):
 * typing "Tomato" into the add field asks food, and the foods come back under "Food catalog".
 *
 * The other native field tests feed the list a finished view, so typing that never searches still passes them. This one
 * reads the request that leaves, and the list that is drawn from the answer.
 */
import { FoodServiceClient } from '@kitchensink/food-service-client';
import { FoodServiceProvider } from '@kitchensink/food-service-client/hooks';
import { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { BackInterceptProvider } from '@commise/ui/back-intercept';
import { ScrollerDragContext } from '@commise/ui/field-reveal';
import { render } from '@commise/ui/testing/tamagui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { useState, type FC } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { foodSearches, json, twoOrigins } from '../../../tests/__integration__/twoOrigins.js';
import { makeIngredientNutrition, makeLookupRetry } from '../../__fixtures__/index.js';
import { useIngredientRowEditor } from '../../hooks/useIngredientRowEditor.js';
import type { DraftAction } from '../draftAction.js';
import { applyDraftAction } from '../props.js';
import { RecipeIngredientsFields } from '../RecipeIngredientsFields.native.js';
import { defaultRecipeFormValues, type RecipeFormValues } from '../values.js';

afterEach(cleanup);

const Host: FC = () => {
    const [values, setValues] = useState<RecipeFormValues>(defaultRecipeFormValues());
    const rowEditor = useIngredientRowEditor({
        surface: {
            kind: 'createForm',
            dispatch: (action: DraftAction) => setValues((current) => applyDraftAction(current, action)),
        },
        lines: values.ingredients,
    });

    return (
        <BackInterceptProvider onUnhandled={() => false}>
            <ScrollerDragContext.Provider value={() => () => undefined}>
                <RecipeIngredientsFields
                    values={values}
                    onChange={setValues}
                    nutrition={makeIngredientNutrition()}
                    lookupRetry={makeLookupRetry()}
                    rowEditor={rowEditor}
                />
            </ScrollerDragContext.Provider>
        </BackInterceptProvider>
    );
};

describe('the add field, native: typing searches food and lists the foods under Food catalog', () => {
    it('asks food for the typed text, and draws the answer in the Food catalog group', async () => {
        const origins = twoOrigins({
            food: foodSearches({
                catalog: () => json({ results: [{ id: 'food_tomato', name: 'Tomatoes, raw', score: 0.9 }] }),
                authored: () => json({ results: [] }),
            }),
        });

        render(
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
                <RecipeServiceProvider client={origins.recipes as RecipeServiceClient}>
                    <FoodServiceProvider client={origins.food as FoodServiceClient} subject="user_cook">
                        <Host />
                    </FoodServiceProvider>
                </RecipeServiceProvider>
            </QueryClientProvider>,
        );
        const field = screen.getByRole('combobox');

        fireEvent.focus(field);
        fireEvent.change(field, { target: { value: 'Tomato' } });

        expect(await screen.findByText('Food catalog', undefined, { timeout: 3000 })).toBeTruthy();
        expect(screen.getByText('Tomatoes, raw')).toBeTruthy();
        expect(origins.sentTo('food').map((each) => each.query.get('query'))).toEqual(['tomato']);
    });
});
