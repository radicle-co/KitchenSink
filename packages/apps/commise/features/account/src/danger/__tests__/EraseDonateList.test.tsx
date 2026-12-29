// @vitest-environment jsdom
/**
 * `EraseDonateList` (web): the recipes a cook may keep public, as checkboxes, or the line that says there are none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { EraseDonateList } from '../EraseDonateList.js';
import { makeDonatableRecipe } from '../__fixtures__/index.js';

afterEach(cleanup);

const noop = () => undefined;

describe('EraseDonateList (web)', () => {
    it('shows the empty-state copy when there are no owner-only recipes', () => {
        render(<EraseDonateList recipes={[]} selectedRecipeIds={[]} onToggleRecipe={noop} />);

        expect(screen.getByText(/no private recipes to publish/i)).toBeTruthy();
    });

    it('renders a checkbox per donatable recipe, reflecting the current selection', () => {
        render(
            <EraseDonateList
                recipes={[
                    makeDonatableRecipe({ id: 'a', title: 'Ramen' }),
                    makeDonatableRecipe({ id: 'b', title: 'Miso Soup' }),
                ]}
                selectedRecipeIds={['b']}
                onToggleRecipe={noop}
            />,
        );

        expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Ramen' }).checked).toBe(false);
        expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Miso Soup' }).checked).toBe(true);
    });

    it('reports a recipe toggle upward with the recipe id', async () => {
        const user = userEvent.setup();
        const onToggleRecipe = vi.fn();
        render(
            <EraseDonateList
                recipes={[makeDonatableRecipe({ id: 'a', title: 'Ramen' })]}
                selectedRecipeIds={[]}
                onToggleRecipe={onToggleRecipe}
            />,
        );

        await user.click(screen.getByRole('checkbox', { name: 'Ramen' }));

        expect(onToggleRecipe).toHaveBeenCalledWith('a');
    });
});
