// @vitest-environment jsdom
/**
 * Web component tests for the account-ERASURE dialog (CR-002 / U4b). Covers every state the mandate requires:
 * closed (renders nothing), open (irreversibility + closure-distinction copy), the donate election across its
 * loading / error / empty / populated branches (and that a failed recipe load never blocks erasure), the
 * phrase gate (confirm disabled until the exact phrase is typed, and while submitting), confirm/cancel/Escape
 * callback contracts, the submitting busy state, and the B17 failure surface.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';

import { stubBoundingRects } from '@commise/ui/testing/bounding-rects';
import { reportResizeOf, resizeObserver } from '@commise/ui/testing/resize-observer';
import { expectWebFooter } from '@commise/ui/testing/dialog-actions-footer';
import { FIELD_CLASS } from '@commise/ui/input';
import { SnackbarHost } from '@commise/ui/snackbar';
import {
    expectProbeHandedBack,
    expectProbeInside,
    expectProbeUndoReachable,
    showProbe,
    snackbarRegionOf,
    SnackbarProbe,
} from '@commise/ui/testing/window-snackbar';

import { accountDangerMessages } from '../messages.js';
import { said, seenLine } from '../__fixtures__/alerts.js';
import { AccountEraseDialog } from '../AccountEraseDialog.js';
import { EraseDeletedRecipes } from '../EraseDeletedRecipes.js';
import { EraseDonateList } from '../EraseDonateList.js';
import { EraseDonateSection } from '../EraseDonateSection.js';
import { EraseRecipesFailed } from '../EraseRecipesFailed.js';
import { EraseRecipesWait } from '../EraseRecipesWait.js';
import type { AccountEraseDialogProps, DonatableRecipe } from '../model.js';
import { makeCancel, makeConfirm, makeDonatableRecipe, makeFailure } from '../__fixtures__/index.js';

const WAIT = 'You can erase your data once your recipes have loaded.';
const READY = 'Your recipes have loaded. You can erase your data now.';
const PHRASE = 'ERASE MY DATA';
const WARNING = 'Your recipes didn’t load. If you erase now, all your private recipes are deleted.';

const ERROR = accountDangerMessages.en.erase.error;

afterEach(cleanup);

const noop = () => undefined;

/** The choice to keep recipes public, as a host nests it. */
const donate = (recipes: readonly DonatableRecipe[], held = false) => (
    <EraseDonateSection>
        <EraseDonateList recipes={recipes} selectedRecipeIds={[]} onToggleRecipe={noop} disabled={held} />
    </EraseDonateSection>
);

function renderDialog(overrides: Partial<AccountEraseDialogProps> = {}): AccountEraseDialogProps {
    const props: AccountEraseDialogProps = {
        open: true,
        children: null,
        confirm: makeConfirm(),
        cancel: makeCancel(),
        alert: { line: '', occurrence: 0 },
        announcement: '',
        phrase: '',
        onPhraseChange: noop,
        ...overrides,
    };
    render(<AccountEraseDialog {...props} />);

    return props;
}

describe('AccountEraseDialog (web) — visibility', () => {
    it('renders nothing while closed', () => {
        renderDialog({ open: false });

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens a dialog that states the action is irreversible and distinct from closing', () => {
        renderDialog();

        expect(screen.getByRole('dialog', { name: 'Erase my data' })).toBeTruthy();
        expect(screen.getByText(/cannot be undone/i)).toBeTruthy();
        expect(screen.getByText(/not the same as closing your account/i)).toBeTruthy();
    });
});

describe('AccountEraseDialog (web) — donate election', () => {
    it('shows a loading status and no checkboxes while recipes load', () => {
        renderDialog({ children: <EraseRecipesWait loaded={0} /> });

        expect(screen.getByText('Loading your recipes')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('surfaces a non-blocking notice when the recipe list fails to load', () => {
        renderDialog({ children: <EraseRecipesFailed /> });

        expect(screen.getByText(/couldn’t load your recipes/i)).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('draws the children between the warning and the phrase field', () => {
        renderDialog({ children: donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })]) });

        const box = screen.getByRole('checkbox', { name: 'Ramen' });
        expect(screen.getByText(/cannot be undone/i).compareDocumentPosition(box)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(box.compareDocumentPosition(screen.getByText(/to confirm, type/i))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });
});

describe('AccountEraseDialog (web) — phrase gate', () => {
    it('disables confirm while the flow does not allow it, whatever is typed', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm() });

        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Erase my data' }).disabled).toBe(true);
    });

    it('enables confirm once the flow allows it', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ disabled: false }) });

        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Erase my data' }).disabled).toBe(false);
    });

    it('reports typing into the confirmation field', () => {
        const onPhraseChange = vi.fn();
        renderDialog({ onPhraseChange });

        fireEvent.change(screen.getByLabelText('Confirmation phrase'), { target: { value: 'ERASE' } });

        expect(onPhraseChange).toHaveBeenCalledWith('ERASE');
    });
});

describe('AccountEraseDialog (web) — confirm / cancel', () => {
    it('confirms erasure when the gate is satisfied', async () => {
        const user = userEvent.setup();
        const onConfirm = vi.fn();
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ disabled: false, onPress: onConfirm }) });

        await user.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('does not confirm while the phrase gate is unsatisfied', async () => {
        const user = userEvent.setup();
        const onConfirm = vi.fn();
        renderDialog({ phrase: '', confirm: makeConfirm({ onPress: onConfirm }) });

        await user.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('lays Cancel then Erase out as DialogActions, so Erase is on top when stacked (buildSpec 1.11)', () => {
        renderDialog({ phrase: PHRASE });

        expectWebFooter(screen.getByRole('button', { name: 'Cancel' }), { sideBySideFrom: 400, shares: 'content' }, [
            'Cancel',
            'Erase my data',
        ]);
    });

    it('cancels via the Cancel control', async () => {
        const user = userEvent.setup();
        const onCancel = vi.fn();
        renderDialog({ cancel: makeCancel({ onPress: onCancel }) });

        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('cancels on Escape (Radix dismiss maps to onCancel)', async () => {
        const user = userEvent.setup();
        const onCancel = vi.fn();
        renderDialog({ cancel: makeCancel({ onPress: onCancel }) });

        await user.keyboard('{Escape}');

        expect(onCancel).toHaveBeenCalled();
    });

    /**
     * ⛔ NO DISMISSAL MID-ERASURE. The flow chains the account leg and the sign-out off the recipe leg's answer, and a
     * dismissal unmounts the flow that owns that chain: the recipe leg finished with no account erasure and no sign-out.
     */
    it('⛔ neither Cancel nor Escape dismisses while erasing', async () => {
        const user = userEvent.setup();
        const onCancel = vi.fn();
        renderDialog({
            phrase: PHRASE,
            confirm: makeConfirm({ busy: true }),
            cancel: makeCancel({ disabled: true, onPress: onCancel }),
        });

        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.keyboard('{Escape}');

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled).toBe(true);
    });
});

describe('AccountEraseDialog (web) — submitting / error (B17: no silent stop)', () => {
    // REWRITTEN for W-24: the confirm is the design-system `Button`, whose busy state is `aria-disabled` + `aria-busy`
    // on a control that STAYS FOCUSABLE (a natively `disabled` button drops focus, WCAG 2.2 SC 2.4.3). The old test
    // asserted `.disabled`, which the hand-rolled button used; the claim that matters, that a press does nothing, is
    // kept below.
    it('marks confirm busy and blocked while erasing, even with a valid phrase, and a press does nothing', async () => {
        const user = userEvent.setup();
        const onConfirm = vi.fn();
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ busy: true, onPress: onConfirm }) });

        const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Erase my data' });
        expect(confirm.getAttribute('aria-disabled')).toBe('true');
        expect(confirm.getAttribute('aria-busy')).toBe('true');
        expect(screen.getByText('Erasing…')).toBeTruthy();

        await user.click(confirm);

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('shows the failure it is given, and speaks it', () => {
        renderDialog({ phrase: PHRASE, ...makeFailure(ERROR) });

        expect(seenLine()).toBeDefined();
        expect(said()).toEqual([ERROR]);
    });

    it('shows and says no failure when it is given none', () => {
        renderDialog({ phrase: PHRASE });

        expect(seenLine()).toBeUndefined();
        expect(said()).toEqual([]);
    });

    it('shows a failure that it must not speak: the dialog was opened after it', () => {
        renderDialog({ phrase: PHRASE, errorLine: ERROR });

        expect(seenLine()).toBeDefined();
        expect(said()).toEqual([]);
    });

    it('lets the cook leave while a request is busy, when Cancel is allowed', async () => {
        const user = userEvent.setup();
        const onCancel = vi.fn();
        renderDialog({
            phrase: PHRASE,
            confirm: makeConfirm({ busy: true }),
            cancel: makeCancel({ onPress: onCancel }),
        });
        const cancel = screen.getByRole('button', { name: 'Cancel' });

        await user.click(cancel);

        expect(onCancel).toHaveBeenCalledTimes(1);
    });
});

/**
 * W-24: the erase dialog wears the same frame and type roles as the Close dialog (`ConfirmDialog`): a `rounded-lg`
 * `paper-overlay` panel, a `section-title` title, a `body` / `inkMuted` description. The warning is no longer an
 * all-red paragraph; colour is not the only cue (build spec §10), so a warning glyph in `dangerText` stands beside
 * words that already say "permanently" and "cannot be undone".
 */
describe('AccountEraseDialog (web) — the shared dialog frame and type roles (W-24)', () => {
    const OLD_TOKENS = /text-heading-lg|text-body-md|text-body-sm|font-display/;

    it('wears the Close dialog’s frame: a rounded-lg paper-overlay panel', () => {
        renderDialog();

        const panel = screen.getByRole('dialog', { name: 'Erase my data' });
        expect(panel.className).toContain('rounded-lg');
        expect(panel.className).toContain('bg-paper-overlay');
        expect(panel.className).not.toContain('bg-paper ');
    });

    it('titles the dialog in the section-title role, not a serif display face', () => {
        renderDialog();

        const title = screen.getByRole('heading', { name: 'Erase my data' });
        expect(title.className).toContain('text-section-title');
        expect(title.className).toContain('text-ink');
        expect(title.className).not.toMatch(OLD_TOKENS);
    });

    it('reads the warning in body / inkMuted, not all red, and pairs the danger colour with a warning glyph', () => {
        renderDialog();

        const warning = screen.getByText(/cannot be undone/i);
        expect(warning.className).toContain('text-body');
        expect(warning.className).toContain('text-ink-muted');
        expect(warning.className).not.toContain('text-danger-text');

        const glyph = screen.getByRole('dialog').querySelector('svg.lucide-triangle-alert');
        expect(glyph).not.toBeNull();
        expect(glyph?.parentElement?.className).toContain('text-danger-text');
        // The description is still what the dialog is described BY.
        expect(screen.getByRole('dialog').getAttribute('aria-describedby')).toBe(warning.id);
    });

    it('uses no pre-overhaul type token anywhere in the dialog', () => {
        renderDialog({
            children: donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })]),
            ...makeFailure(ERROR),
        });

        const dirty = Array.from(screen.getByRole('dialog').querySelectorAll('[class]')).filter((node) =>
            OLD_TOKENS.test(node.getAttribute('class') ?? ''),
        );

        expect(dirty.map((node) => node.outerHTML.slice(0, 80))).toEqual([]);
    });

    it('takes the phrase in the design-system Input, named by its label and described by the prompt', () => {
        renderDialog();

        const field = screen.getByLabelText('Confirmation phrase');
        expect(field.className).toContain(FIELD_CLASS.split(' ')[0] ?? '');
        expect(field.className).toContain('min-h-12');
        expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toContain(PHRASE);
    });

    it('draws Cancel on the secondary surface and Erase on the filled destructive surface', () => {
        renderDialog({ phrase: PHRASE });

        expect(screen.getByRole('button', { name: 'Cancel' }).className).toContain('border-line-control');
        expect(screen.getByRole('button', { name: 'Erase my data' }).className).toContain('bg-danger');
    });
});

describe('AccountEraseDialog (web) — recipes that hold a private food (private foods spec section 8)', () => {
    it('lists them under "These will be deleted", before the phrase, with no control to keep them', () => {
        renderDialog({
            children: (
                <>
                    {donate([makeDonatableRecipe({ id: 'a', title: 'Soup' })])}
                    <EraseDeletedRecipes
                        groups={[
                            {
                                reason: 'privateFood',
                                recipes: [makeDonatableRecipe({ id: 'b', title: 'My oat bake' })],
                            },
                        ]}
                    />
                </>
            ),
        });

        expect(screen.getByRole('heading', { name: 'These will be deleted' })).toBeTruthy();
        expect(screen.getByText('It uses foods only you can see, so it can’t be shared.')).toBeTruthy();
        expect(screen.getByText('My oat bake')).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: 'My oat bake' })).toBeNull();
        expect(screen.getByRole('checkbox', { name: 'Soup' })).toBeTruthy();
    });

    it('with every private recipe blocked, the existing "everything will be deleted" line stands and the block lists them', () => {
        renderDialog({
            children: (
                <>
                    {donate([])}
                    <EraseDeletedRecipes
                        groups={[
                            {
                                reason: 'privateFood',
                                recipes: [makeDonatableRecipe({ id: 'b', title: 'My oat bake' })],
                            },
                        ]}
                    />
                </>
            ),
        });

        expect(screen.getByText('You have no private recipes to publish. Everything will be deleted.')).toBeTruthy();
        expect(screen.getByText('My oat bake')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('adds nothing when no recipe holds a private food', () => {
        renderDialog({ children: <EraseDeletedRecipes groups={[]} /> });

        expect(screen.queryByText('These will be deleted')).toBeNull();
    });
});

// jsdom lacks `scrollIntoView`; the double is taken back after each test, since it stands on the prototype.
let scrolled: Mock;

beforeEach(() => {
    scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
});

afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

// Stated layout: jsdom lays nothing out, so the browser's size reports are played by the test.
let restoreRects: (() => void) | undefined;

/**
 * The dialog is the frame. Above the actions row stand the buttons' box, then the measured box (the waiting line and
 * the buttons), then the foot. `measured` is the buttons' own height when a case states none.
 *
 * @sideEffect Replaces `getBoundingClientRect` until `afterEach` restores it.
 */
function layout(sizes: { frame: number; buttons: number; measured?: number; whole: number }): void {
    restoreRects?.();
    restoreRects = stubBoundingRects((element) => {
        if (element.getAttribute('role') === 'dialog') {
            return { width: 320, height: sizes.frame };
        }

        if (element.querySelector(':scope > [data-dialog-actions]') !== null) {
            return { width: 320, height: sizes.buttons };
        }

        if (element.querySelector(':scope > * > [data-dialog-actions]') !== null) {
            return { width: 320, height: sizes.measured ?? sizes.buttons };
        }

        return element.querySelector(':scope > * > * > [data-dialog-actions]') === null
            ? undefined
            : { width: 320, height: sizes.whole };
    });
}

/** The browser reporting sizes to every watching observer. */
const report = (): void => {
    act(() => {
        reportResizeOf(resizeObserver.observed);
    });
};

afterEach(() => {
    restoreRects?.();
    restoreRects = undefined;
    resizeObserver.observed.clear();
});

/**
 * The actions stay on screen (owner ruling 2026-12-13) and never take the whole card (WCAG 2.4.11, designer must-fix
 * 2026-12-28): at 200% text on a 320 px window the body outgrows the card, and a foot over half of the card scrolls as
 * the LAST item of the scroller instead of covering the field. Else it is `sticky` at the scroller's bottom. The foot
 * is the same node either way, so focus stays and the error is not read out twice. The rule reads the height of the
 * waiting line and the buttons, not the error line's, so a refused press never unpins the foot.
 *
 * jsdom lays nothing out, so the heights are stated: the dialog is the frame, the foot and its buttons' box each report
 * the height their role has in the case.
 */
describe('AccountEraseDialog (web) — the foot is the last item of the scroller', () => {
    const scroller = (element: HTMLElement): HTMLElement | null => element.closest('.overflow-y-auto');

    const foot = (): HTMLElement => {
        const actions = screen.getByRole('button', { name: 'Cancel' }).closest('[data-dialog-actions]');

        return actions?.parentElement?.parentElement?.parentElement as HTMLElement;
    };

    it('scrolls the phrase field with the body, and the field is not in the foot', () => {
        renderDialog();

        expect(scroller(screen.getByLabelText('Confirmation phrase'))).not.toBeNull();
        expect(foot().contains(screen.getByLabelText('Confirmation phrase'))).toBe(false);
    });

    it('puts Cancel and Erase in the foot, and the foot last in the scroller, pinned in it', () => {
        layout({ frame: 600, buttons: 132, whole: 132 });
        renderDialog({ phrase: PHRASE });
        report();

        expect(foot().contains(screen.getByRole('button', { name: 'Cancel' }))).toBe(true);
        expect(foot().contains(screen.getByRole('button', { name: 'Erase my data' }))).toBe(true);
        expect(scroller(foot())?.lastElementChild).toBe(foot());
        expect(foot().className).toContain('sticky');
        expect(foot().className).toContain('bottom-0');
    });

    it('puts the busy line in the foot', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ busy: true }), cancel: makeCancel({ disabled: true }) });

        expect(foot().contains(screen.getByText('Erasing…'))).toBe(true);
    });

    it('puts the error in the foot', () => {
        renderDialog({ phrase: PHRASE, ...makeFailure(ERROR) });

        expect(foot().contains(seenLine() ?? null)).toBe(true);
    });

    it('scrolls the foot with the body when the buttons are taller than half the dialog, as the same last item', () => {
        layout({ frame: 250, buttons: 132, whole: 132 });
        renderDialog({ phrase: PHRASE });
        report();

        expect(foot().className).not.toContain('sticky');
        expect(scroller(foot())?.lastElementChild).toBe(foot());
        expect(scroller(foot())?.style.scrollPaddingBottom).toBe('');
    });

    it('scrolls the foot with the body when the waiting line and the buttons together are over half', () => {
        layout({ frame: 264, buttons: 100, measured: 200, whole: 200 });
        renderDialog({ phrase: PHRASE, children: <EraseRecipesWait loaded={0} />, waitLine: WAIT });
        report();

        // Kills: measuring the buttons alone, which leaves a foot that covers the field.
        expect(foot().className).not.toContain('sticky');
    });

    it('keeps the foot pinned, with scroll padding of its whole height, when the buttons are exactly half', () => {
        layout({ frame: 264, buttons: 132, whole: 180 });
        renderDialog({ phrase: PHRASE });
        report();

        expect(foot().className).toContain('sticky');
        expect(scroller(foot())?.style.scrollPaddingBottom).toBe('180px');
    });

    it('stays pinned when the error arrives and the whole foot is over half, because the error line does not count', () => {
        const base: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm({ disabled: false }),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        layout({ frame: 264, buttons: 132, whole: 132 });
        const { rerender } = render(<AccountEraseDialog {...base} />);
        report();
        expect(foot().className).toContain('sticky');

        // The refused press adds the error line: the whole foot is now 180, over half of 264, the buttons still 132.
        layout({ frame: 264, buttons: 132, whole: 180 });
        rerender(<AccountEraseDialog {...base} {...makeFailure(ERROR)} />);
        report();

        const measured = screen.getByRole('button', { name: 'Cancel' }).closest('[data-dialog-actions]')
            ?.parentElement?.parentElement;

        expect(seenLine()).toBeDefined();
        expect(measured?.contains(seenLine() ?? null)).toBe(false);
        expect(foot().className).toContain('sticky');
    });

    it('scrolls nothing when it opens, though the foot is measured then', () => {
        layout({ frame: 600, buttons: 132, whole: 132 });
        renderDialog({ phrase: PHRASE });
        report();

        expect(document.activeElement).toBe(screen.getByRole('heading'));
        expect(scrolled.mock.contexts).toEqual([]);
    });

    /** Open with a pinned foot, focus `target`, then let the foot grow; answers what was scrolled into view since. */
    const growFootWhileFocused = (target: () => HTMLElement, frame: number): unknown[] => {
        layout({ frame, buttons: 132, whole: 132 });
        // The waiting line is what makes the foot grow while a field in the body has focus.
        renderDialog({ phrase: PHRASE, children: <EraseRecipesWait loaded={0} />, waitLine: WAIT });
        report();
        target().focus();
        scrolled.mockClear();

        layout({ frame, buttons: 132, whole: 180 });
        report();

        return scrolled.mock.contexts;
    };

    it('brings the focused phrase field clear again when the pinned foot grows', () => {
        const field = (): HTMLElement => screen.getByLabelText('Confirmation phrase');

        expect(growFootWhileFocused(field, 600)).toEqual([field()]);
    });

    it.each([
        ['free', false],
        ['held', true],
    ])('scrolls nothing when a %s row, not the phrase field, has focus', (_kind, held) => {
        const row = (): HTMLElement => screen.getByRole('checkbox', { name: 'Ramen' });
        layout({ frame: 600, buttons: 132, whole: 132 });
        renderDialog({
            phrase: PHRASE,
            children: donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })], held),
            announcement: READY,
        });
        report();
        row().focus();
        scrolled.mockClear();

        layout({ frame: 600, buttons: 132, whole: 180 });
        report();

        expect(scrolled.mock.contexts).toEqual([]);
    });

    it('scrolls nothing when a foot button has focus', () => {
        expect(growFootWhileFocused(() => screen.getByRole('button', { name: 'Cancel' }), 600)).toEqual([]);
    });

    it('brings the focused phrase field into view when the foot is not pinned, as the body above it can grow', () => {
        const contexts = growFootWhileFocused(() => screen.getByLabelText('Confirmation phrase'), 250);

        expect(contexts).toEqual([screen.getByLabelText('Confirmation phrase')]);
    });

    it('brings the focused phrase field clear again when the wait ends and the foot pins over it', () => {
        const base: AccountEraseDialogProps = {
            open: true,
            children: <EraseRecipesWait loaded={0} />,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        layout({ frame: 264, buttons: 100, measured: 200, whole: 200 });
        const { rerender } = render(<AccountEraseDialog {...base} waitLine={WAIT} />);
        report();
        screen.getByLabelText('Confirmation phrase').focus();
        scrolled.mockClear();

        layout({ frame: 264, buttons: 100, whole: 100 });
        rerender(<AccountEraseDialog {...base} announcement={READY} />);
        report();

        expect(foot().className).toContain('sticky');
        expect(scrolled.mock.contexts).toContain(screen.getByLabelText('Confirmation phrase'));
    });

    it('brings the focused phrase field clear again when the line changes and the foot keeps its height', () => {
        const base: AccountEraseDialogProps = {
            open: true,
            children: <EraseRecipesWait loaded={0} />,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        layout({ frame: 600, buttons: 132, whole: 180 });
        const { rerender } = render(<AccountEraseDialog {...base} waitLine={WAIT} />);
        report();
        screen.getByLabelText('Confirmation phrase').focus();
        scrolled.mockClear();

        rerender(<AccountEraseDialog {...base} waitLine={WARNING} />);
        report();

        expect(scrolled.mock.contexts).toContain(screen.getByLabelText('Confirmation phrase'));
    });

    it('brings the focused phrase field clear again when the line goes and the foot pins over it', () => {
        const base: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        layout({ frame: 264, buttons: 100, measured: 200, whole: 200 });
        const { rerender } = render(<AccountEraseDialog {...base} waitLine={WAIT} />);
        report();
        screen.getByLabelText('Confirmation phrase').focus();
        scrolled.mockClear();

        // A shortened phrase takes the line away, and nothing is announced.
        layout({ frame: 264, buttons: 100, whole: 100 });
        rerender(<AccountEraseDialog {...base} phrase="ERASE MY DAT" />);
        report();

        expect(foot().className).toContain('sticky');
        expect(scrolled.mock.contexts).toContain(screen.getByLabelText('Confirmation phrase'));
    });

    it('brings the focused phrase field clear again when the waiting line turns into the warning', () => {
        const base: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        layout({ frame: 600, buttons: 132, whole: 180 });
        const { rerender } = render(<AccountEraseDialog {...base} waitLine={WAIT} />);
        report();
        screen.getByLabelText('Confirmation phrase').focus();
        scrolled.mockClear();

        layout({ frame: 600, buttons: 132, whole: 210 });
        rerender(<AccountEraseDialog {...base} waitLine={WARNING} />);
        report();

        expect(foot().className).toContain('sticky');
        expect(scrolled.mock.contexts).toContain(screen.getByLabelText('Confirmation phrase'));
    });

    it('keeps Cancel focused, and the same node, when the foot starts to scroll', () => {
        layout({ frame: 600, buttons: 132, whole: 132 });
        renderDialog({ phrase: PHRASE });
        report();
        const cancel = screen.getByRole('button', { name: 'Cancel' });
        cancel.focus();

        layout({ frame: 250, buttons: 132, whole: 132 });
        report();

        expect(screen.getByRole('button', { name: 'Cancel' })).toBe(cancel);
        expect(document.activeElement).toBe(cancel);
    });
});

describe('AccountEraseDialog (web) — offers the snackbar an outlet', () => {
    function WithHost({ open }: { readonly open: boolean }) {
        return (
            <SnackbarHost>
                <SnackbarProbe />
                <AccountEraseDialog
                    open={open}
                    children={null}
                    confirm={makeConfirm()}
                    cancel={makeCancel()}
                    alert={{ line: '', occurrence: 0 }}
                    announcement=""
                    phrase=""
                    onPhraseChange={noop}
                />
            </SnackbarHost>
        );
    }

    it('draws a snackbar shown while it is open inside it, reachable by keyboard, and Undo works', async () => {
        render(<WithHost open />);
        showProbe();

        expectProbeInside(screen.getByRole('dialog'));
        await expectProbeUndoReachable(screen.getByRole('dialog'));
    });

    it('sits the snackbar 16 above the pinned foot, so it never covers Cancel or Erase', () => {
        // Only the footer holds the buttons without the title, so only it reports a height; the dialog itself
        // reports none.
        const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
        ) {
            const holdsButtons =
                this.querySelector('[data-dialog-actions]') !== null || this.hasAttribute('data-dialog-actions');

            return new DOMRect(0, 0, 320, holdsButtons && this.querySelector('h2') === null ? 96 : 0);
        });

        try {
            render(<WithHost open />);

            // Kills: no footHeight (the snackbar covers the buttons), and measuring the whole dialog.
            expect(snackbarRegionOf(screen.getByRole('dialog')).style.bottom).toBe('calc(96px + 1rem)');
        } finally {
            measure.mockRestore();
        }
    });

    it('lifts the snackbar by nothing while the foot scrolls with the body, so it is not 16 above a foot it left', () => {
        layout({ frame: 250, buttons: 132, whole: 132 });
        render(<WithHost open />);
        report();

        // Kills: a lift by the foot's height while the foot is no longer pinned (no lift sets no bottom at all).
        expect(snackbarRegionOf(screen.getByRole('dialog')).style.bottom).toBe('');
    });

    it('hands the same snackbar back when it closes', () => {
        const { rerender } = render(<WithHost open />);
        showProbe();
        rerender(<WithHost open={false} />);

        expectProbeHandedBack();
    });

    it('scrolls in an inner box, so the absolute outlet stays put while the content scrolls', () => {
        render(<WithHost open />);
        const dialog = screen.getByRole('dialog');
        const scroller = screen.getByRole('heading', { level: 2 }).parentElement?.parentElement as HTMLElement;

        // Kills: the dialog scrolling itself, which carries an absolutely placed snackbar away with the content.
        expect(dialog.className).not.toContain('overflow-y-auto');
        expect(scroller.className).toContain('overflow-y-auto');
        expect(dialog.contains(scroller)).toBe(true);
    });
});

describe('AccountEraseDialog (web) — waiting for the recipes', () => {
    it('says why the confirm action waits', () => {
        renderDialog({ children: <EraseRecipesWait loaded={0} />, waitLine: WAIT });

        expect(screen.getByText(WAIT, { selector: '[role="status"]' })).toBeTruthy();
        const button = screen.getByRole('button', { name: 'Erase my data' });
        expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(WAIT);
    });

    it('holds no count before the first page', () => {
        renderDialog({ children: <EraseRecipesWait loaded={0} /> });

        expect(screen.queryByRole('progressbar')).toBeNull();
    });

    it('says how far it is, outside any live region, with a named bar', () => {
        renderDialog({ children: <EraseRecipesWait loaded={200} total={300} /> });

        const bar = screen.getByRole('progressbar', { name: 'Loading your recipes' });
        expect(bar.getAttribute('aria-valuenow')).toBe('200');
        expect(screen.getByText('200 of 300').closest('[aria-live], [role="status"]')).toBeNull();
    });

    it('says the end of a wait once', () => {
        renderDialog({ announcement: READY });

        expect(screen.getAllByText(READY)).toHaveLength(1);
    });

    it('says the warning, not that the recipes loaded, when the wait ends without them', () => {
        const props: AccountEraseDialogProps = {
            open: true,
            children: <EraseRecipesFailed />,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        const { rerender } = render(<AccountEraseDialog {...props} waitLine={WAIT} />);
        const region = screen.getByText(WAIT, { selector: '[aria-live], [role="status"]' });

        rerender(<AccountEraseDialog {...props} waitLine={WARNING} />);

        expect(region.textContent).toBe(WARNING);
        // One region says it; the button's description is not a region.
        expect(screen.getAllByText(WARNING).filter((node) => node.closest('[role="status"]') !== null)).toHaveLength(1);
        expect(screen.queryByText(READY)).toBeNull();
        // The longer text stays in the list's place and is not spoken a second time.
        expect(screen.getByText(/couldn’t load your recipes/i).closest('[aria-live], [role="status"]')).toBeNull();
    });

    it('describes the button with the warning, and shows a failure above it', () => {
        renderDialog({ phrase: PHRASE, waitLine: WARNING, ...makeFailure(ERROR) });

        const button = screen.getByRole('button', { name: 'Erase my data' });
        const described = button.getAttribute('aria-describedby') ?? '';
        expect(document.getElementById(described)?.textContent).toBe(WARNING);
        expect(seenLine()?.compareDocumentPosition(screen.getByText(WARNING, { selector: '[role="status"]' }))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });

    it('holds both spoken regions, empty, before there is anything to say, and speaks into those', () => {
        const props: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: '',
            onPhraseChange: noop,
        };
        const { rerender } = render(<AccountEraseDialog {...props} />);
        const regions = Array.from(screen.getByRole('dialog').querySelectorAll('[aria-live], [role="status"]'));
        expect(regions.map((node) => node.textContent)).toEqual(['', '']);

        rerender(<AccountEraseDialog {...props} waitLine={WAIT} />);
        expect(regions.map((node) => node.textContent)).toEqual([WAIT, '']);

        rerender(<AccountEraseDialog {...props} announcement={READY} />);
        expect(regions.map((node) => node.textContent)).toEqual(['', READY]);
    });

    /** The box around the line and the spoken regions: the parent of the first of them. */
    const waitBox = (): HTMLElement | null =>
        screen.getByRole('dialog').querySelector<HTMLElement>('[aria-live], [role="status"]')?.parentElement ?? null;

    it('takes no room and draws no icon while there is no line', () => {
        renderDialog();

        expect(waitBox()?.className).toBe('contents');
        expect(waitBox()?.querySelector('svg')).toBeNull();
    });

    it('pads the line and draws its icon', () => {
        renderDialog({ waitLine: WAIT });

        expect(waitBox()?.className.split(' ')).toContain('pt-2');
        expect(waitBox()?.querySelector('svg')).not.toBeNull();
    });

    it('says nothing while there is no wait', () => {
        renderDialog();

        expect(screen.queryByText(WAIT)).toBeNull();
        expect(screen.queryByText(READY)).toBeNull();
        expect(screen.getByRole('button', { name: 'Erase my data' }).getAttribute('aria-describedby')).toBeNull();
    });
});

describe('AccountEraseDialog (web) — the deleted groups', () => {
    const hidden = (id: string) => makeDonatableRecipe({ id, title: `Recipe ${id}` });

    it('uses singular words for a group of one', () => {
        renderDialog({
            children: (
                <>
                    {donate([])}
                    <EraseDeletedRecipes groups={[{ reason: 'hidden', recipes: [hidden('a')] }]} />
                </>
            ),
        });

        expect(screen.getByText('1 recipe can’t be kept as it is.')).toBeTruthy();
        expect(screen.getByText('It’s hidden, so only you can see it. A hidden recipe can’t be kept.')).toBeTruthy();
    });

    it('uses the plural sentence for two recipes with a private food', () => {
        renderDialog({
            children: (
                <>
                    {donate([])}
                    <EraseDeletedRecipes groups={[{ reason: 'privateFood', recipes: [hidden('a'), hidden('b')] }]} />
                </>
            ),
        });

        expect(screen.getByText('They use foods only you can see, so they can’t be shared.')).toBeTruthy();
    });

    it('uses plural words for a group of two, and counts every group', () => {
        renderDialog({
            children: (
                <>
                    {donate([])}
                    <EraseDeletedRecipes
                        groups={[
                            { reason: 'hidden', recipes: [hidden('a'), hidden('b')] },
                            { reason: 'privateFood', recipes: [hidden('c')] },
                        ]}
                    />
                </>
            ),
        });

        expect(screen.getByText('3 recipes can’t be kept as they are.')).toBeTruthy();
        expect(
            screen.getByText('These are hidden, so only you can see them. A hidden recipe can’t be kept.'),
        ).toBeTruthy();
        expect(screen.getByText('It uses foods only you can see, so it can’t be shared.')).toBeTruthy();
    });
});

describe('AccountEraseDialog (web) — a second failure in the same words', () => {
    it('puts the words into the other region, so they are said again', () => {
        const props: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: ERROR, occurrence: 1 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        const regionOf = (): number => screen.getAllByRole('alert').findIndex((node) => node.textContent === ERROR);
        const { rerender } = render(<AccountEraseDialog {...props} />);
        const first = regionOf();

        rerender(<AccountEraseDialog {...props} alert={{ line: ERROR, occurrence: 2 }} />);

        expect(regionOf()).not.toBe(first);
        expect(regionOf()).toBeGreaterThanOrEqual(0);
    });
});

describe('AccountEraseDialog (web) — a held row when the try fails', () => {
    it('keeps the focus on the row', () => {
        const props: AccountEraseDialogProps = {
            open: true,
            children: donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })], true),
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        const { rerender } = render(<AccountEraseDialog {...props} />);
        const row = screen.getByRole('checkbox', { name: 'Ramen' });
        row.focus();

        rerender(<AccountEraseDialog {...props} {...makeFailure(ERROR)} />);

        expect(document.activeElement).toBe(row);
    });
});

describe('AccountEraseDialog (web) — where the focus is at opening', () => {
    const title = (): HTMLElement => screen.getByRole('heading', { name: 'Erase my data' });

    it.each<[string, AccountEraseDialogProps['children']]>([
        ['a list that loads', <EraseRecipesWait key="wait" loaded={0} />],
        ['a whole list', donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })])],
        ['a list that failed', <EraseRecipesFailed key="failed" />],
        ['a locked list', donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })], true)],
    ])('is the title, with %s, also when it is opened again', (_state, children) => {
        const props: AccountEraseDialogProps = {
            open: true,
            children,
            confirm: makeConfirm(),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: '',
            onPhraseChange: noop,
        };
        const { rerender } = render(<AccountEraseDialog {...props} />);
        expect(document.activeElement).toBe(title());

        rerender(<AccountEraseDialog {...props} open={false} />);
        rerender(<AccountEraseDialog {...props} />);

        expect(document.activeElement).toBe(title());
    });

    it('is no Tab stop: the first Tab goes on to the first control', async () => {
        renderDialog({ children: donate([makeDonatableRecipe({ id: 'a', title: 'Ramen' })]) });

        expect(title().tabIndex).toBe(-1);
        await userEvent.tab();

        expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Ramen' }));
    });
});
