// @vitest-environment jsdom
/**
 * Component tests for the subscription upgrade nudge (web; FR-046), converted to Radix `Dialog` per
 * B6/CR-003 — mirrors the W5 `PullUpdatesDialog` pattern, INCLUDING its explicit focus-capture/restore: the
 * nudge is triggered from a premium-gated widget's own control (a sibling elsewhere in the tree, reached
 * through `useHomeNudge()`, never an owned `Dialog.Trigger`), so Radix's own default `onCloseAutoFocus`
 * would restore focus nowhere (see `PullUpdatesDialog`'s module doc). Covers: closed (nothing rendered),
 * open (accessible dialog named by the title), dismiss/upgrade both fire `onDismiss`, Escape closes AND
 * fires `onDismiss` AND returns focus to the sibling opener, and focus is trapped while open.
 *
 * `useOncePerSessionNudge`'s own lifecycle, which is where "at most once per session" actually lives, is pinned
 * once for both apps in `@commise/features-core`'s `home/__tests__/useOncePerSessionNudge.test.tsx`;
 * `HomeWidgetSurface.test` drives the seam end-to-end through a gated widget. The mobile mirror is
 * `mobile/tests/components/home/SubscriptionNudge.native.test.tsx`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { buttonSurfaceClass } from '@commise/ui/button';
import { SnackbarHost } from '@commise/ui/snackbar';
import {
    expectProbeHandedBack,
    expectProbeInside,
    expectProbeUndoReachable,
    showProbe,
    snackbarRegionOf,
    SnackbarProbe,
} from '@commise/ui/testing/window-snackbar';

import { NUDGE_FOOTER } from '@commise/features-core/home';
import { expectWebFooter } from '@commise/ui/testing/dialog-actions-footer';

import { SubscriptionNudge } from '../SubscriptionNudge';

afterEach(cleanup);

describe('SubscriptionNudge (web) — closed', () => {
    it('renders nothing while closed', () => {
        render(<SubscriptionNudge open={false} onDismiss={() => undefined} />);

        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('SubscriptionNudge (web) — open', () => {
    it('renders an accessible dialog named by the nudge title, with its body copy', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);

        expect(screen.getByRole('dialog', { name: 'Unlock Commise Pro' })).toBeTruthy();
        expect(screen.getByText('Upgrade to Commise Pro to use this feature.')).toBeTruthy();
    });

    it('the dismiss action fires onDismiss', async () => {
        const user = userEvent.setup();
        const onDismiss = vi.fn();
        render(<SubscriptionNudge open onDismiss={onDismiss} />);

        await user.click(screen.getByRole('button', { name: 'Maybe later' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('the upgrade action fires onDismiss (010 not yet shipped — wired as a distinct action already)', async () => {
        const user = userEvent.setup();
        const onDismiss = vi.fn();
        render(<SubscriptionNudge open onDismiss={onDismiss} />);

        await user.click(screen.getByRole('button', { name: 'See plans' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('lays Maybe later then See plans out as DialogActions, so See plans holds the main place', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);

        expectWebFooter(screen.getByRole('button', { name: 'Maybe later' }), NUDGE_FOOTER, [
            'Maybe later',
            'See plans',
        ]);
    });

    it('reserves the device safe-area inset below the bottom-sheet content, preserving its base padding (U5)', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);

        // This sheet is pinned to the bottom edge, so its foot must clear the device home indicator. The
        // bottom padding is `2rem` (the sheet's `p-8` foot) PLUS the safe-area inset, so with `env(...)` = 0
        // the base padding equals the foot and only real devices see the extra inset. The two must stay in
        // lockstep — the literal `2rem` here and the `p-8` utility are the same length spelled two ways.
        //
        // REWRITTEN for the snackbar's outlet: the bottom padding moved from the dialog to the box that wraps the
        // action row, because the row and that padding together are the snackbar's foot (it sits 16 above the
        // buttons). The dialog keeps its side and top padding.
        const dialog = screen.getByRole('dialog', { name: 'Unlock Commise Pro' });
        // Rewritten for C2 (TEST-CHANGE, qse): the foot is the box around the `DialogActions` footer, found by its
        // marker rather than by a parent walk from the button.
        const foot = screen
            .getByRole('button', { name: 'Maybe later' })
            .closest('[data-dialog-actions]')?.parentElement;

        expect(foot?.className).toContain('pb-[calc(2rem+env(safe-area-inset-bottom))]');
        expect(dialog.className).toContain('px-8 pt-8');
        // No bottom padding of its own, so the inset is not counted twice.
        expect(dialog.className).not.toMatch(/\b(p|pb)-/u);
    });
});

// Designer ruling 2026-11-01 (`nativeBoards/designAnswers.md`): the copy is the `meta` role on both platforms, and the
// title is the `cardTitle` role, the same role as the native title. A role class carries its size, leading and weight,
// so no raw size, weight or face class may sit beside it.
describe('SubscriptionNudge (web) — type roles', () => {
    const RAW_TYPE = /^(text-(xs|sm|base|lg|xl|\d?xl)|font-(display|body|normal|medium|semibold|bold))$/u;

    it('sets the title in the cardTitle role', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);
        const classes = screen.getByRole('heading', { name: 'Unlock Commise Pro' }).className.split(' ');

        expect(classes).toContain('text-card-title');
        expect(classes.filter((name) => RAW_TYPE.test(name))).toEqual([]);
    });

    it('sets the copy in the meta role', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);
        const classes = screen.getByText('Upgrade to Commise Pro to use this feature.').className.split(' ');

        expect(classes).toContain('text-meta');
        expect(classes.filter((name) => RAW_TYPE.test(name))).toEqual([]);
    });
});

describe('SubscriptionNudge (web) — Radix a11y machinery (B6/CR-003)', () => {
    it('Escape fires onDismiss and returns focus to the sibling trigger that opened it', async () => {
        const user = userEvent.setup();
        const onDismiss = vi.fn();

        function Harness() {
            const [open, setOpen] = useState(false);

            return (
                <>
                    <button type="button" onClick={() => setOpen(true)}>
                        Gated feature
                    </button>
                    <SubscriptionNudge
                        open={open}
                        onDismiss={() => {
                            onDismiss();
                            setOpen(false);
                        }}
                    />
                </>
            );
        }

        render(<Harness />);
        await user.click(screen.getByRole('button', { name: 'Gated feature' }));

        expect(screen.getByRole('dialog')).toBeTruthy();

        await user.keyboard('{Escape}');

        expect(onDismiss).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).toBeNull();

        // Radix's FocusScope restores focus via an unmount-cleanup `setTimeout(0)` — a real macrotask.
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Gated feature' }));
    });

    it('traps focus inside the dialog while open (Tab cannot reach a sibling control)', async () => {
        const user = userEvent.setup();

        render(
            <>
                <SubscriptionNudge open onDismiss={() => undefined} />
                <button type="button">Outside sibling</button>
            </>,
        );

        // Radix marks everything outside the dialog `aria-hidden` while trapped, so the sibling is
        // intentionally unreachable through `getByRole` — look it up by text instead.
        const outside = screen.getByText('Outside sibling');

        for (let index = 0; index < 6; index += 1) {
            await user.tab();
            expect(document.activeElement).not.toBe(outside);
        }
    });
});

describe('SubscriptionNudge — the design-system Button (UI overhaul slice 2)', () => {
    const tokensOf = (className: string): string[] => className.split(/\s+/u);

    it('upgrades through a primary chevronRight Button and dismisses through a secondary clock one, as mobile does', () => {
        render(<SubscriptionNudge open onDismiss={() => undefined} />);

        const upgrade = screen.getByRole('button', { name: 'See plans' });
        const dismiss = screen.getByRole('button', { name: 'Maybe later' });

        expect(tokensOf(upgrade.className)).toEqual(expect.arrayContaining(tokensOf(buttonSurfaceClass('primary'))));
        expect(upgrade.querySelector('svg.lucide-chevron-right')).not.toBeNull();
        expect(tokensOf(dismiss.className)).toEqual(expect.arrayContaining(tokensOf(buttonSurfaceClass('secondary'))));
        expect(dismiss.querySelector('svg.lucide-clock')).not.toBeNull();
    });
});

describe('SubscriptionNudge (web) — offers the snackbar an outlet', () => {
    function WithHost({ open }: { readonly open: boolean }) {
        return (
            <SnackbarHost>
                <SnackbarProbe />
                <SubscriptionNudge open={open} onDismiss={() => undefined} />
            </SnackbarHost>
        );
    }

    it('draws a snackbar shown while it is open inside it, reachable by keyboard, and Undo works', async () => {
        render(<WithHost open />);
        showProbe();

        expectProbeInside(screen.getByRole('dialog'));
        await expectProbeUndoReachable(screen.getByRole('dialog'));
    });

    it('hands the same snackbar back when it closes', () => {
        const { rerender } = render(<WithHost open />);
        showProbe();
        rerender(<WithHost open={false} />);

        expectProbeHandedBack();
    });

    it('sits the snackbar 16 above the action row: the row and the sheet padding under it are its foot', () => {
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const holdsButtons = this.querySelector('button') !== null && this.querySelector('h2') === null;

            return new DOMRect(0, 0, 320, holdsButtons ? 104 : 0);
        });
        render(<WithHost open />);

        // Kills: no footHeight (the snackbar covers the buttons), and measuring the whole sheet.
        // The sheet holds the announcement slot and the snackbar region, so the region is found through the helper.
        expect(snackbarRegionOf(screen.getByRole('dialog')).style.bottom).toBe('calc(104px + 1rem)');
    });
});
