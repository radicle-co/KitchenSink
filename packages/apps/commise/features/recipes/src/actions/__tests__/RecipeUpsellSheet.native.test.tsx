/**
 * The native Pro sheet a free-tier cook gets for "Private" in the editor (E1; build spec §7.7 item 2, §6.4): the
 * twin of `RecipeUpsellSheet.tsx` and of `CollectionUpsellSheet.native.tsx`. The plain fact, then **See Pro** and
 * **Not now** of equal weight, nothing pre-selected (DSA Art. 25).
 */
import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RecipeUpsellSheetProps } from '../model.js';
import { RecipeUpsellSheet } from '../RecipeUpsellSheet.native.js';
import { describeNativeFooter } from '@commise/ui/testing/dialog-actions-footer-native';
import { render, renderWithTamagui } from '@commise/ui/testing/tamagui';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';

/** The one subscription-entry-point switch (spec 010 T-035), flipped per test: it ships OFF. */
const entryPoints = vi.hoisted(() => ({ on: false }));

vi.mock('@commise/features-account', () => ({
    get SUBSCRIPTION_ENTRY_POINTS_ON() {
        return entryPoints.on;
    },
}));

afterEach(() => {
    cleanup();
    entryPoints.on = false;
});

function upsell(over: Partial<RecipeUpsellSheetProps> = {}) {
    const props: RecipeUpsellSheetProps = {
        open: true,
        variant: { kind: 'noSlot', total: 50 },
        onOpenChange: vi.fn(),
        onSeePremium: vi.fn(),
        ...over,
    };

    render(
        <LocaleProvider locale="en">
            <RecipeUpsellSheet {...props} />
        </LocaleProvider>,
    );

    return props;
}

describe('RecipeUpsellSheet (native)', () => {
    it('noSlot: is titled for a full set of slots and says how to free one', () => {
        upsell();

        expect(screen.getByRole('heading', { name: 'Keep more recipes private' })).toBeTruthy();
        expect(
            screen.getByText(
                'All 50 of your private slots are in use. Pro has no limit. To free a slot, make a private recipe public or delete one.',
            ),
        ).toBeTruthy();
    });

    it('noSlot: states the limit the server gave, never a number of its own', () => {
        upsell({ variant: { kind: 'noSlot', total: 75 } });

        expect(screen.getByText(/^All 75 of your private slots are in use\./u)).toBeTruthy();
    });

    it('noSlot: says 15 when the server says 15 (the free limit of 2026-12-06)', () => {
        upsell({ variant: { kind: 'noSlot', total: 15 } });

        expect(screen.getByText(/^All 15 of your private slots are in use\./u)).toBeTruthy();
    });

    it('⛔ noSlot never uses the retired Pro lines', () => {
        upsell({ variant: { kind: 'noSlot', total: 50 } });

        expect(screen.queryByText(/part of Pro/u)).toBeNull();
        expect(screen.queryByText(/keep a recipe to yourself/u)).toBeNull();
        expect(screen.queryByText(/Public recipes are free/u)).toBeNull();
    });

    it('offers See Pro and Not now as equals: the same tier, neither the primary', () => {
        entryPoints.on = true;
        upsell();

        expect(screen.getByRole('button', { name: 'See Pro' }).className).toBe(
            screen.getByRole('button', { name: 'Not now' }).className,
        );
    });

    it('reports See Pro, and closes from Not now', () => {
        entryPoints.on = true;
        const props = upsell();

        fireEvent.click(screen.getByRole('button', { name: 'See Pro' }));
        expect(props.onSeePremium).toHaveBeenCalledOnce();

        fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
        expect(props.onOpenChange).toHaveBeenCalledWith(false);
    });

    it('⛔ switch off: states the fact and offers only a close control - no See Pro, no Pro link', () => {
        const props = upsell();

        expect(screen.queryByRole('button', { name: 'See Pro' })).toBeNull();
        expect(screen.getAllByRole('button', { name: 'Not now' })).toHaveLength(1);
        expect(props.onSeePremium).not.toHaveBeenCalled();
    });

    it('draws nothing while shut', () => {
        upsell({ open: false });

        expect(screen.queryByText('Not now')).toBeNull();
    });
});

describeNativeFooter({
    name: 'RecipeUpsellSheet',
    layout: RECIPE_FOOTERS.recipeUpsell,
    order: ['See Pro', 'Not now'],
    renderAt: (textScale) => {
        entryPoints.on = true;
        renderWithTamagui(
            <LocaleProvider locale="en">
                <RecipeUpsellSheet
                    open
                    variant={{ kind: 'noSlot', total: 50 }}
                    onOpenChange={vi.fn()}
                    onSeePremium={vi.fn()}
                />
            </LocaleProvider>,
            'light',
            textScale,
        );
    },
});
