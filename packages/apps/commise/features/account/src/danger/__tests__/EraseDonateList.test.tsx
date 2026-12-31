// @vitest-environment jsdom
/**
 * `EraseDonateList` (web): the recipes a cook may keep public, as checkboxes, or the line that says there are none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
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

        expect(screen.getByRole('checkbox', { name: 'Ramen' }).getAttribute('aria-checked')).toBe('false');
        expect(screen.getByRole('checkbox', { name: 'Miso Soup' }).getAttribute('aria-checked')).toBe('true');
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

describe('EraseDonateList (web) — disabled', () => {
    const ramen = makeDonatableRecipe({ id: 'a', title: 'Ramen' });
    const miso = makeDonatableRecipe({ id: 'b', title: 'Miso Soup' });

    it('keeps each row in the Tab order, says it is disabled, and a press or Space changes nothing', async () => {
        const user = userEvent.setup();
        const onToggleRecipe = vi.fn();
        render(<EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={onToggleRecipe} disabled />);
        const row = screen.getByRole('checkbox', { name: 'Ramen' });

        expect(row.getAttribute('aria-disabled')).toBe('true');
        expect(row.hasAttribute('disabled')).toBe(false);

        await user.tab();

        expect(document.activeElement).toBe(row);

        await user.keyboard(' ');

        expect(document.activeElement).toBe(row);

        await user.click(row);

        expect(onToggleRecipe).not.toHaveBeenCalled();
    });

    it('keeps a chosen title in ink and draws one that is not chosen muted', () => {
        render(<EraseDonateList recipes={[ramen, miso]} selectedRecipeIds={['a']} onToggleRecipe={noop} disabled />);

        expect(screen.getByText('Ramen').className).not.toContain('text-ink-muted');
        expect(screen.getByText('Miso Soup').className).toContain('text-ink-muted');
    });
});

describe('EraseDonateList (web) — by keyboard', () => {
    it('Space on a free row chooses it once', async () => {
        const user = userEvent.setup();
        const onToggleRecipe = vi.fn();
        render(
            <EraseDonateList
                recipes={[makeDonatableRecipe({ id: 'a', title: 'Ramen' })]}
                selectedRecipeIds={[]}
                onToggleRecipe={onToggleRecipe}
            />,
        );

        await user.tab();
        await user.keyboard(' ');

        expect(onToggleRecipe.mock.calls).toEqual([['a']]);
    });
});

describe('EraseDonateList (web) — the box of a held row', () => {
    it('draws a chosen box as held', () => {
        const recipes = [makeDonatableRecipe({ id: 'a', title: 'Ramen' })];
        render(<EraseDonateList recipes={recipes} selectedRecipeIds={['a']} onToggleRecipe={noop} disabled />);

        expect(screen.getByRole('checkbox', { name: 'Ramen' }).querySelector('.bg-ink-muted')).not.toBeNull();
    });
});

describe('EraseDonateList (web) — a free and a held row', () => {
    const ramen = makeDonatableRecipe({ id: 'a', title: 'Ramen' });

    const draw = (disabled: boolean) => {
        render(<EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={noop} disabled={disabled} />);

        return {
            row: screen.getByRole('checkbox', { name: 'Ramen' }).className.split(' '),
            title: screen.getByText('Ramen').className.split(' '),
        };
    };

    it('draws a free row in ink with the press pointer', () => {
        const free = draw(false);

        expect(free.title).toContain('text-ink');
        expect(free.row).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));
        expect(free.row).not.toContain('cursor-default');
    });

    it('draws a held row that is not chosen muted, with the plain cursor', () => {
        const held = draw(true);

        expect(held.title).toContain('text-ink-muted');
        expect(held.row).toContain('cursor-default');
    });
});
