// @vitest-environment jsdom
/**
 * The Pro sheet a free-tier cook gets for "Private" in the editor (E1; build spec §7.7 item 2, §6.4): **See Pro** and **Not now**, equal in size and weight, side by side, nothing
 * pre-selected — true, and not a distortion of the choice (DSA Art. 25). The twin of `CollectionUpsellSheet`.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectWebFooter } from '@commise/ui/testing/dialog-actions-footer';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';
import type { RecipeUpsellSheetProps } from '../model.js';
import { RecipeUpsellSheet } from '../RecipeUpsellSheet.js';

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

describe('RecipeUpsellSheet (web)', () => {
    it('noSlot: is titled for a full set of slots and says how to free one', () => {
        upsell();

        expect(screen.getByRole('dialog', { name: 'Keep more recipes private' })).toBeTruthy();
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

    it('offers See Pro and Not now as equals: the same tier, side by side, neither the primary', () => {
        entryPoints.on = true;
        upsell();
        const see = screen.getByRole('button', { name: 'See Pro' });
        const notNow = screen.getByRole('button', { name: 'Not now' });

        expect(see.className).toBe(notNow.className);
        expect(see.closest('.gap-3')).toBe(notNow.closest('.gap-3'));
    });

    it('lays the pair out as DialogActions: See Pro, then Not now, so Not now holds the main place', () => {
        entryPoints.on = true;
        upsell();

        expectWebFooter(screen.getByRole('button', { name: 'See Pro' }), RECIPE_FOOTERS.recipeUpsell, [
            'See Pro',
            'Not now',
        ]);
    });

    it('reports See Pro, and closes from Not now', async () => {
        entryPoints.on = true;
        const user = userEvent.setup();
        const props = upsell();

        await user.click(screen.getByRole('button', { name: 'See Pro' }));
        expect(props.onSeePremium).toHaveBeenCalledOnce();

        await user.click(screen.getByRole('button', { name: 'Not now' }));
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

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
