/**
 * `EraseDonateList` (native): the recipes a cook may keep public, as checkbox rows, or the line that says there are
 * none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { render, renderWithTamagui, resolvedColour } from '@commise/ui/testing/tamagui';
import { scaledTypeSize } from '@commise/ui/scaled-type';
import { nativeTokens } from '@commise/ui/native';
import { role } from '@commise/ui/colors';
import { rgb } from '@commise/ui/testing/system-color-scheme';

import { EraseDonateList } from '../EraseDonateList.native.js';
import { makeDonatableRecipe } from '../__fixtures__/index.js';

afterEach(cleanup);

const noop = () => undefined;
const ramen = makeDonatableRecipe({ id: 'a', title: 'Ramen' });

describe('EraseDonateList (native)', () => {
    it('shows the empty-state copy when there are no owner-only recipes', () => {
        render(<EraseDonateList recipes={[]} selectedRecipeIds={[]} onToggleRecipe={noop} />);

        expect(screen.getByText(/no private recipes to publish/i)).toBeTruthy();
    });

    it('renders a checkbox per donatable recipe, reflecting the current selection', () => {
        render(
            <EraseDonateList
                recipes={[ramen, makeDonatableRecipe({ id: 'b', title: 'Miso Soup' })]}
                selectedRecipeIds={['b']}
                onToggleRecipe={noop}
            />,
        );

        // react-native-web renders `aria-checked` only for the checked state (absent when unchecked).
        expect(screen.getByRole('checkbox', { name: 'Ramen' }).getAttribute('aria-checked')).not.toBe('true');
        expect(screen.getByRole('checkbox', { name: 'Miso Soup' }).getAttribute('aria-checked')).toBe('true');
    });

    it('⛔ aligns a recipe row to its top, so the box sits on the first line of a title that wraps', () => {
        render(<EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={noop} />);

        // The glyph centres its box on the first line of the text beside it only when the row aligns to the top. A
        // `center` row puts the box level with the middle of a wrapped title (seen on Android at 2x text).
        const row = within(screen.getByRole('checkbox', { name: 'Ramen' })).getByText('Ramen').parentElement;

        expect(row).not.toBeNull();
        expect(getComputedStyle(row ?? document.body).alignItems).toBe('flex-start');
    });

    it("⛔ draws a recipe title at its role's capped size, so the box sits on the title's first line at the largest text", () => {
        const IOS_AX5_SCALE = 3.1;

        // The box is centred in a slot one capped `meta` line tall. A title drawn with React Native's raw Text grows
        // with the OS scale past that cap (about 3.1x on iOS at AX5), so its first line outgrows the slot and the box
        // looks high (iOS shot, 2026-11-15). The house Text with the same role grows and stops at the same cap.
        renderWithTamagui(
            <EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={noop} />,
            'light',
            IOS_AX5_SCALE,
        );

        const title = within(screen.getByRole('checkbox', { name: 'Ramen' })).getByText('Ramen');

        expect(Number.parseFloat(getComputedStyle(title).fontSize)).toBe(
            scaledTypeSize('meta', IOS_AX5_SCALE).fontSize,
        );
        expect(scaledTypeSize('meta', IOS_AX5_SCALE).fontSize).toBe(nativeTokens.type.meta.fontSize * 2);
    });

    it('reports a recipe toggle upward with the recipe id', () => {
        const onToggleRecipe = vi.fn();
        render(<EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={onToggleRecipe} />);

        fireEvent.click(screen.getByRole('checkbox', { name: 'Ramen' }));

        expect(onToggleRecipe).toHaveBeenCalledWith('a');
    });
});

describe('EraseDonateList (native) — disabled', () => {
    it('says that a row is disabled, and a press changes nothing', () => {
        const onToggleRecipe = vi.fn();
        render(<EraseDonateList recipes={[ramen]} selectedRecipeIds={[]} onToggleRecipe={onToggleRecipe} disabled />);
        const row = screen.getByRole('checkbox', { name: ramen.title });

        fireEvent.click(row);

        expect(row.getAttribute('aria-disabled')).toBe('true');
        expect(onToggleRecipe).not.toHaveBeenCalled();
    });
});

describe('EraseDonateList (native) — the look of a held row', () => {
    it('draws a chosen title in ink and one that is not chosen muted', () => {
        renderWithTamagui(
            <EraseDonateList
                recipes={[ramen, makeDonatableRecipe({ id: 'b', title: 'Miso Soup' })]}
                selectedRecipeIds={['a']}
                onToggleRecipe={noop}
                disabled
            />,
            'light',
        );

        expect(resolvedColour(screen.getByText('Ramen'), 'color')).toBe(rgb(role.ink));
        expect(resolvedColour(screen.getByText('Miso Soup'), 'color')).toBe(rgb(role.inkMuted));
    });
});
