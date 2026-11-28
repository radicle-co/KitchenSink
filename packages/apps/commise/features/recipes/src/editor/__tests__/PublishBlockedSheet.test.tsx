// @vitest-environment jsdom
/**
 * Component tests for the web `PublishBlockedSheet`: what a Publish says when the cook chose Private and cannot keep it
 * (owner ruling 2026-10-26): every private slot used (an imported public-web recipe is no exception, ADR-0077 section 6). The two actions carry EQUAL weight,
 * side by side, neither preselected; Escape, the scrim and Close all mean Keep as draft and NEVER publish (DSA Art. 25: no
 * nudge into making public what the cook asked to keep private). Focus moves into the sheet and returns to the opener.
 * Paid features are hidden everywhere until feature 010 exists, so the Pro line is asserted ABSENT.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { expectWebFooter } from '@commise/ui/testing/dialog-actions-footer';

import { RECIPE_FOOTERS } from '../../__tests__/sheetFooterFit.js';
import { PublishBlockedSheet } from '../PublishBlockedSheet.js';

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

const TITLE = 'Your private slots are full';

function renderSheet() {
    const handlers = { onKeepDraft: vi.fn(), onPublishPublic: vi.fn() };

    render(<PublishBlockedSheet open slotTotal={50} {...handlers} />);

    return handlers;
}

describe('PublishBlockedSheet (web) for a recipe copied from a web page (ADR-0089)', () => {
    it('says it can only be private, and offers Keep as draft but no Publish as public', () => {
        const onKeepDraft = vi.fn();

        render(<PublishBlockedSheet open slotTotal={50} refusal="policy.webPage" onKeepDraft={onKeepDraft} />);

        expect(screen.getByText(/A recipe copied from a web page can only be private/u)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Publish as public' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Keep as draft' })).toBeTruthy();
    });
});

describe('PublishBlockedSheet (web)', () => {
    it('noSlot: a dialog named "Your private slots are full", saying how many are in use', () => {
        renderSheet();

        expect(screen.getByRole('dialog', { name: TITLE })).toBeTruthy();
        expect(
            screen.getByText(
                'All 50 of your private slots are in use, so this recipe can’t be private right now. You can publish it as public, or keep it as a draft. Nothing is lost either way.',
            ),
        ).toBeTruthy();
    });

    it('⛔ never shows a count it does not know: with no slot total, noSlot says all slots are in use, with no number', () => {
        render(<PublishBlockedSheet open slotTotal={undefined} onKeepDraft={vi.fn()} onPublishPublic={vi.fn()} />);

        expect(
            screen.getByText(
                'Your private slots are all in use, so this recipe can’t be private right now. You can publish it as public, or keep it as a draft. Nothing is lost either way.',
            ),
        ).toBeTruthy();
        expect(screen.queryByText(/\{total\}|All 0|\d/u)).toBeNull();
    });

    it('⛔ sells no Pro while there is no subscription page: no upsell line, no See Pro', () => {
        renderSheet();

        expect(screen.queryByText(/\bPro\b/u)).toBeNull();
        expect(screen.queryByRole('button', { name: 'See Pro' })).toBeNull();
    });

    it('switch on: the slots case adds the Pro line (the other position of the one switch)', () => {
        entryPoints.on = true;
        renderSheet();

        expect(screen.getByText(/^Pro gives you unlimited private recipes/u)).toBeTruthy();
    });

    it('closed, it shows nothing', () => {
        render(<PublishBlockedSheet open={false} slotTotal={50} onKeepDraft={vi.fn()} onPublishPublic={vi.fn()} />);

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('Keep as draft keeps the draft and does not publish', () => {
        const { onKeepDraft, onPublishPublic } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Keep as draft' }));

        expect(onKeepDraft).toHaveBeenCalledTimes(1);
        expect(onPublishPublic).not.toHaveBeenCalled();
    });

    it('Publish as public publishes', () => {
        const { onKeepDraft, onPublishPublic } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Publish as public' }));

        expect(onPublishPublic).toHaveBeenCalledTimes(1);
        expect(onKeepDraft).not.toHaveBeenCalled();
    });

    it('⛔ Escape means Keep as draft and never publishes', async () => {
        const { onKeepDraft, onPublishPublic } = renderSheet();

        await userEvent.keyboard('{Escape}');

        expect(onKeepDraft).toHaveBeenCalledTimes(1);
        expect(onPublishPublic).not.toHaveBeenCalled();
    });

    it('⛔ the Close control means Keep as draft and never publishes', () => {
        const { onKeepDraft, onPublishPublic } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onKeepDraft).toHaveBeenCalledTimes(1);
        expect(onPublishPublic).not.toHaveBeenCalled();
    });

    it('⛔ a press on the scrim means Keep as draft and never publishes', async () => {
        const { onKeepDraft, onPublishPublic } = renderSheet();
        // Radix listens for a press outside its content on the document, registered a tick after it mounts.
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        act(() => {
            fireEvent.pointerDown(document.body);
            fireEvent.pointerUp(document.body);
            fireEvent.click(document.body);
        });

        expect(onKeepDraft).toHaveBeenCalledTimes(1);
        expect(onPublishPublic).not.toHaveBeenCalled();
    });

    // Rewritten for C2 (TEST-CHANGE, qse): the two actions are `DialogActions`, so the old "always one row" is no
    // longer the rule. Equal weight holds in both layouts, and the main place goes to the choice that changes nothing.
    it('⛔ EQUAL weight: the same pill and source order, stacked or side by side, neither the first focus', () => {
        renderSheet();

        const keep = screen.getByRole('button', { name: 'Keep as draft' });
        const publish = screen.getByRole('button', { name: 'Publish as public' });

        expect(keep.className).toBe(publish.className);
        expectWebFooter(keep, RECIPE_FOOTERS.publishBlocked, ['Publish as public', 'Keep as draft']);
        expect(document.activeElement).not.toBe(keep);
        expect(document.activeElement).not.toBe(publish);
    });

    it('is a centred dialog at most 448 px wide from sm (a bottom sheet below it), per the platform guidelines', () => {
        renderSheet();

        const classes = screen.getByRole('dialog').className.split(/\s+/u);

        expect(classes).toContain('sm:max-w-md');
        expect(classes).not.toContain('sm:max-w-lg');
    });

    it('opens focus on its title (tabindex -1) and traps Tab inside', async () => {
        renderSheet();

        const dialog = screen.getByRole('dialog', { name: TITLE });
        const heading = screen.getByRole('heading', { name: TITLE });

        await waitFor(() => expect(document.activeElement).toBe(heading));
        expect(heading.getAttribute('tabindex')).toBe('-1');

        for (let press = 0; press < 6; press += 1) {
            await userEvent.tab();
            expect(dialog.contains(document.activeElement)).toBe(true);
        }
    });

    it('moves focus into the sheet on open and back to the opener when it closes', async () => {
        const Host: FC = () => {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <button type="button" onClick={() => setOpen(true)}>
                        Publish
                    </button>
                    <PublishBlockedSheet
                        open={open}
                        slotTotal={50}
                        onKeepDraft={() => setOpen(false)}
                        onPublishPublic={() => setOpen(false)}
                    />
                </>
            );
        };

        render(<Host />);
        const opener = screen.getByRole('button', { name: 'Publish' });
        opener.focus();

        await userEvent.click(opener);

        const dialog = await screen.findByRole('dialog', { name: TITLE });
        await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Keep as draft' }));
        });

        await waitFor(() => expect(document.activeElement).toBe(opener));
    });
});
