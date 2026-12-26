/**
 * Native component tests for the account-ERASURE dialog (CR-002 / U4b), rendered via react-native-web under
 * jsdom. Mirrors the web leaf across every branch — closed, open (irreversibility + closure distinction), the
 * donate election (loading / error / empty / populated + toggle), the phrase gate (disabled until the exact
 * phrase, and while submitting), confirm/cancel, and the B17 failure surface — so the two platform renders
 * can't drift on behaviour or the destructive gate.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { createElement, type ComponentProps, type ComponentType } from 'react';
import type { ColorSchemeName, KeyboardAvoidingView as KeyboardAvoidingViewType } from 'react-native';
import { role, roleDark } from '@commise/ui/colors';
import { describeNativeFooter } from '@commise/ui/testing/dialog-actions-footer-native';
import { pillOf } from '@commise/ui/testing/button-pill';
import { rgb, systemScheme } from '@commise/ui/testing/system-color-scheme';

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { AccountEraseDialog } from '../AccountEraseDialog.native.js';
import { accountDangerMessages } from '../messages.js';
import type { AccountEraseDialogProps } from '../model.js';
import { makeDonatableRecipe } from '../__fixtures__/index.js';
import { render, renderWithTamagui, resolvedColour } from '@commise/ui/testing/tamagui';
import { scaledTypeSize } from '@commise/ui/scaled-type';
import { nativeTokens } from '@commise/ui/native';

const PHRASE = 'ERASE MY DATA';

// The real ScrollView and KeyboardAvoidingView, their elements marked: jsdom has no keyboard and no layout, so "the
// field and the actions move clear of the keyboard" is asserted as "they sit in the keyboard avoider, in a scroll
// region whose first tap reaches a control".
// REWRITTEN for the Tamagui card: the dialog's scroller is Tamagui's `ScrollView`, marked the same way.
vi.mock('tamagui', async (importOriginal) => {
    const { withMarkedScrollView } = await import('@commise/ui/testing/marked-scroll-view');

    return withMarkedScrollView(
        await importOriginal<{ ScrollView: ComponentType<{ keyboardShouldPersistTaps?: string }> }>(),
    );
});

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();
    const { withSystemScheme } = await import('@commise/ui/testing/system-color-scheme');

    return withSystemScheme({
        ...actual,
        KeyboardAvoidingView: (props: ComponentProps<typeof KeyboardAvoidingViewType>) =>
            createElement('div', { 'data-keyboard-avoider': true }, createElement(actual.KeyboardAvoidingView, props)),
    });
});

afterEach(() => {
    cleanup();
    systemScheme.current = null;
});

const noop = () => undefined;

function renderDialog(overrides: Partial<AccountEraseDialogProps> = {}): AccountEraseDialogProps {
    const props: AccountEraseDialogProps = {
        open: true,
        donatableRecipes: [],
        selectedRecipeIds: [],
        onToggleRecipe: noop,
        phrase: '',
        onPhraseChange: noop,
        onConfirm: noop,
        onCancel: noop,
        ...overrides,
    };
    render(<AccountEraseDialog {...props} />);

    return props;
}

describe('AccountEraseDialog (native) — visibility', () => {
    it('renders nothing while closed', () => {
        renderDialog({ open: false });

        expect(screen.queryByRole('button', { name: 'Erase my data' })).toBeNull();
    });

    it('states the action is irreversible and distinct from closing', () => {
        renderDialog();

        expect(screen.getByText(/cannot be undone/i)).toBeTruthy();
        expect(screen.getByText(/not the same as closing your account/i)).toBeTruthy();
    });
});

describe('AccountEraseDialog (native) — donate election', () => {
    it('shows a loading status and no checkboxes while recipes load', () => {
        renderDialog({ recipesLoading: true });

        expect(screen.getByText('Loading your recipes')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('surfaces a non-blocking notice when the recipe list fails to load', () => {
        renderDialog({ recipesError: true });

        expect(screen.getByText(/couldn’t load your recipes/i)).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('shows the empty-state copy when there are no owner-only recipes', () => {
        renderDialog({ donatableRecipes: [] });

        expect(screen.getByText(/no private recipes to publish/i)).toBeTruthy();
    });

    it('renders a checkbox per donatable recipe, reflecting the current selection', () => {
        renderDialog({
            donatableRecipes: [
                makeDonatableRecipe({ id: 'a', title: 'Ramen' }),
                makeDonatableRecipe({ id: 'b', title: 'Miso Soup' }),
            ],
            selectedRecipeIds: ['b'],
        });

        // react-native-web renders `aria-checked` only for the checked state (absent when unchecked).
        expect(screen.getByRole('checkbox', { name: 'Ramen' }).getAttribute('aria-checked')).not.toBe('true');
        expect(screen.getByRole('checkbox', { name: 'Miso Soup' }).getAttribute('aria-checked')).toBe('true');
    });

    it('⛔ aligns a recipe row to its top, so the box sits on the first line of a title that wraps', () => {
        renderDialog({ donatableRecipes: [makeDonatableRecipe({ id: 'a', title: 'Ramen' })] });

        // The glyph centres its box on the first line of the text beside it only when the row aligns to the top. A
        // `center` row puts the box level with the middle of a wrapped title (seen on Android at 2x text).
        expect(getComputedStyle(screen.getByRole('checkbox', { name: 'Ramen' })).alignItems).toBe('flex-start');
    });

    it("⛔ draws a recipe title at its role's capped size, so the box sits on the title's first line at the largest text", () => {
        const IOS_AX5_SCALE = 3.1;

        // The box is centred in a slot one capped `meta` line tall. A title drawn with React Native's raw Text grows
        // with the OS scale past that cap (about 3.1x on iOS at AX5), so its first line outgrows the slot and the box
        // looks high (iOS shot, 2026-11-15). The house Text with the same role grows and stops at the same cap.
        renderWithTamagui(
            <AccountEraseDialog
                open
                donatableRecipes={[makeDonatableRecipe({ id: 'a', title: 'Ramen' })]}
                selectedRecipeIds={[]}
                onToggleRecipe={noop}
                phrase=""
                onPhraseChange={noop}
                onConfirm={noop}
                onCancel={noop}
            />,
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
        renderDialog({ donatableRecipes: [makeDonatableRecipe({ id: 'a', title: 'Ramen' })], onToggleRecipe });

        fireEvent.click(screen.getByRole('checkbox', { name: 'Ramen' }));

        expect(onToggleRecipe).toHaveBeenCalledWith('a');
    });
});

describe('AccountEraseDialog (native) — phrase gate', () => {
    it('disables confirm until the exact phrase is typed', () => {
        renderDialog({ phrase: 'erase my data' });

        expect(screen.getByRole('button', { name: 'Erase my data' }).getAttribute('aria-disabled')).toBe('true');
    });

    it('enables confirm once the exact phrase is present', () => {
        renderDialog({ phrase: PHRASE });

        expect(screen.getByRole('button', { name: 'Erase my data' }).getAttribute('aria-disabled')).not.toBe('true');
    });

    it('shows what was typed and asks the keyboard for capitals without correcting them', () => {
        renderDialog({ phrase: 'ERASE M' });

        const field = screen.getByLabelText('Confirmation phrase');

        expect(screen.getByDisplayValue('ERASE M')).toBe(field);
        expect(field.getAttribute('autocapitalize')).toBe('characters');
        expect(field.getAttribute('autocorrect')).toBe('off');
    });

    it('reports typing into the confirmation field', () => {
        const onPhraseChange = vi.fn();
        renderDialog({ onPhraseChange });

        fireEvent.change(screen.getByLabelText('Confirmation phrase'), { target: { value: 'ERASE' } });

        expect(onPhraseChange).toHaveBeenCalledWith('ERASE');
    });
});

describe('AccountEraseDialog (native) — confirm / cancel', () => {
    it('confirms erasure when the gate is satisfied', () => {
        const onConfirm = vi.fn();
        renderDialog({ phrase: PHRASE, onConfirm });

        fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('does not confirm while the phrase gate is unsatisfied', () => {
        const onConfirm = vi.fn();
        renderDialog({ phrase: '', onConfirm });

        fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('cancels via the Cancel control', () => {
        const onCancel = vi.fn();
        renderDialog({ onCancel });

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    /**
     * ⛔ NO DISMISSAL MID-ERASURE, as on web. A dismissal unmounts the flow that chains the account leg and the
     * sign-out off the recipe leg's answer. The hardware-back path (`onRequestClose`) follows the same rule; a
     * react-native-web render cannot raise it, so only the Cancel control is driven here.
     */
    it('⛔ Cancel does not dismiss while erasing', () => {
        const onCancel = vi.fn();
        renderDialog({ phrase: PHRASE, submitting: true, onCancel });

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Cancel' }).getAttribute('aria-disabled')).toBe('true');
    });
});

describe('AccountEraseDialog (native) — submitting / error (B17: no silent stop)', () => {
    it('marks confirm busy and disabled while erasing, even with a valid phrase', () => {
        renderDialog({ phrase: PHRASE, submitting: true });

        const confirm = screen.getByRole('button', { name: 'Erase my data' });
        expect(confirm.getAttribute('aria-disabled')).toBe('true');
        expect(screen.getByText('Erasing…')).toBeTruthy();
    });

    it('surfaces the failure copy when the erasure request fails', () => {
        renderDialog({ phrase: PHRASE, submitError: true });

        expect(screen.getByText('We couldn’t start erasing your data. Try again.')).toBeTruthy();
    });

    it('does not show the error while a submit is still in flight', () => {
        renderDialog({ phrase: PHRASE, submitError: true, submitting: true });

        expect(screen.queryByText(/couldn’t start erasing/i)).toBeNull();
    });

    it('shows no error when nothing has failed', () => {
        renderDialog({ phrase: PHRASE });

        expect(screen.queryByText(/couldn’t start erasing/i)).toBeNull();
    });
});

// `docs/design/compactHeightLayout.md` §9 (A7): sideways, the keyboard covered the phrase field and both actions, and
// nothing moved them. The dialog now sits on the design system's `DialogFrame`.
describe('AccountEraseDialog (native) — the keyboard', () => {
    // REWRITTEN (qse TEST-CHANGE, owner ruling 2026-12-13): the actions no longer sit in the scroll region, they are
    // pinned under it (the pinned-footer rows below prove that). This row keeps the phrase field in a region whose
    // first tap lands, and both actions in the keyboard avoider. That the first tap on Erase presses it with the
    // keyboard up is now proved on the device (accountErasure: Maestro does not retry a tap by default), not by this
    // row.
    it('keeps the phrase field in the keyboard avoider, in a region whose first tap lands, and both actions in the avoider', () => {
        renderDialog({ phrase: PHRASE });

        const field = screen.getByLabelText('Confirmation phrase');

        expect(field.closest('[data-keyboard-avoider]')).not.toBeNull();
        expect(field.closest('[data-scroll-region]')?.getAttribute('data-scroll-region')).toBe('handled');

        for (const name of ['Erase my data', 'Cancel']) {
            expect(screen.getByRole('button', { name }).closest('[data-keyboard-avoider]')).not.toBeNull();
        }
    });

    // A native dialog carries no name of its own: its header names it, so the title is said once
    // (`docs/design/nativeContainerNames.md` N1).
    // The dialog is the one that holds the title, found from the title: React Native Web's own `Modal` adds a second
    // `role="dialog"` wrapper around it when `animationType` is `none` (reduce motion on, or not yet read, as in jsdom),
    // and a native device renders no such wrapper.
    it('is a dialog named by its title header alone, so the title is said once', () => {
        renderDialog();

        const dialog = screen.getByRole('heading', { name: 'Erase my data' }).closest('[role="dialog"]');

        expect(dialog).not.toBeNull();
        expect(within(dialog as HTMLElement).getByRole('heading', { name: 'Erase my data' })).toBeTruthy();
        expect(dialog?.getAttribute('aria-label')).toBeNull();
    });
});

/**
 * The actions stay on screen (owner ruling 2026-12-13): at the largest text the dialog's body outgrows the card, and
 * Cancel and "Erase my data" sat inside the scrolling body, below the screen edge, where a cook could not reach them.
 * They, and the busy line and the error that answer a press, sit under the scroller; the phrase field stays in it.
 */
describe('AccountEraseDialog (native) — the pinned footer', () => {
    const scrollRegionOf = (element: HTMLElement): Element | null => element.closest('[data-scroll-region]');

    it('keeps the phrase field in the scrolling body', () => {
        renderDialog();

        expect(scrollRegionOf(screen.getByLabelText('Confirmation phrase'))).not.toBeNull();
    });

    it('keeps Cancel and Erase outside the scrolling body, in the keyboard avoider', () => {
        renderDialog({ phrase: PHRASE });

        for (const name of ['Erase my data', 'Cancel']) {
            const control = screen.getByRole('button', { name });

            expect(scrollRegionOf(control)).toBeNull();
            expect(control.closest('[data-keyboard-avoider]')).not.toBeNull();
        }
    });

    it('keeps the busy line outside the scrolling body', () => {
        renderDialog({ phrase: PHRASE, submitting: true });

        expect(scrollRegionOf(screen.getByText('Erasing…'))).toBeNull();
    });

    it('keeps the error outside the scrolling body', () => {
        renderDialog({ phrase: PHRASE, submitError: true });

        expect(scrollRegionOf(screen.getByText(/couldn’t start erasing/i))).toBeNull();
    });
});

/**
 * A screen reader hears what answers a press (staff review 2026-12-13): the busy line is a polite live region, as
 * ConfirmDialog's is, and the error is an alert. Both sit in the pinned footer, so they are not under the scroller.
 */
describe('AccountEraseDialog (native) — the footer is announced', () => {
    it('says the busy line politely', () => {
        renderDialog({ phrase: PHRASE, submitting: true });

        expect(screen.getByText('Erasing…').closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    });

    it('says the error as an alert', () => {
        renderDialog({ phrase: PHRASE, submitError: true });

        expect(within(screen.getByRole('alert')).getByText(accountDangerMessages.en.erase.error)).toBeTruthy();
    });
});

/**
 * D15: the dialog paints from colour roles at render, as the web twin does. A failure is `dangerText`, body copy AND
 * the warning `inkMuted` as in the Close dialog (W-24: the warning is no longer all red; its `dangerText` glyph is the
 * colour cue, beside words that already say "permanently" and "cannot be undone"), a heading and a recipe `ink`, the
 * phrase field `ink` inside a `lineControl` edge, and Erase the `danger` fill under its `onAction` label (4.66:1 in
 * both themes).
 */
describe.each(['light', 'dark'] as const satisfies readonly NonNullable<ColorSchemeName>[])(
    'AccountEraseDialog (native) — the %s scheme',
    (scheme) => {
        const colours = scheme === 'dark' ? roleDark : role;
        const e = accountDangerMessages.en.erase;
        const style = (element: Element): CSSStyleDeclaration => getComputedStyle(element);

        // REWRITTEN (qse TEST-CHANGE, owner ruling 2026-12-13): the text is the house Text now, which paints colour
        // through a theme variable, so it is read with `resolvedColour`. The expected colours are unchanged.
        it('paints the warning and the body in inkMuted and the donate heading in ink — not all red (W-24)', () => {
            systemScheme.current = scheme;
            renderDialog();

            expect(resolvedColour(screen.getByText(e.warning), 'color')).toBe(rgb(colours.inkMuted));
            expect(resolvedColour(screen.getByText(e.distinction), 'color')).toBe(rgb(colours.inkMuted));
            expect(resolvedColour(screen.getByRole('heading', { name: e.donateHeading }), 'color')).toBe(
                rgb(colours.ink),
            );
        });

        it('pairs the warning with a warning glyph in dangerText, so colour is not the only cue (W-24)', () => {
            systemScheme.current = scheme;
            renderDialog();

            const glyph = document.querySelector('[data-icon-name="triangle-alert"]');

            expect(glyph).not.toBeNull();
            expect(glyph?.getAttribute('data-icon-color')?.toLowerCase()).toBe(colours.dangerText.toLowerCase());
        });

        it('draws the phrase field ink inside a lineControl edge, and Erase on the danger fill', () => {
            systemScheme.current = scheme;
            renderDialog({ phrase: PHRASE });
            const field = screen.getByLabelText(e.phraseLabel);
            const erase = screen.getByRole('button', { name: e.confirm });

            expect(style(field).color).toBe(rgb(colours.ink));
            expect(style(field).borderTopColor).toBe(rgb(colours.lineControl));
            // Rewritten for C2 (TEST-CHANGE, qse): Erase is the design-system Button now, so its fill is on the painted
            // pill.
            expect(style(pillOf(erase)).backgroundColor).toBe(rgb(colours.danger));
            expect(resolvedColour(within(erase).getByText(e.confirm), 'color')).toBe(rgb(colours.onAction));
            // Cancel is the design-system secondary Button now: its label is `ink`, where the hand-built one was
            // `inkMuted`.
            expect(
                resolvedColour(within(screen.getByRole('button', { name: e.cancel })).getByText(e.cancel), 'color'),
            ).toBe(rgb(colours.ink));
        });

        it('lists a donatable recipe in ink, and a failed erase in dangerText', () => {
            systemScheme.current = scheme;
            renderDialog({ donatableRecipes: [makeDonatableRecipe({ id: 'r1', title: 'Soup' })], submitError: true });

            // The title and the error are the house Text, which paints colour through a theme variable, so both are
            // resolved.
            expect(resolvedColour(screen.getByText('Soup'), 'color')).toBe(rgb(colours.ink));
            expect(resolvedColour(screen.getByText(e.error), 'color')).toBe(rgb(colours.dangerText));
        });
    },
);

describe('AccountEraseDialog (native) — recipes that hold a private food (private foods spec section 8)', () => {
    it('lists them under "These will be deleted" with no control to keep them', () => {
        renderDialog({
            donatableRecipes: [makeDonatableRecipe({ id: 'a', title: 'Soup' })],
            blockedRecipes: [makeDonatableRecipe({ id: 'b', title: 'My oat bake' })],
        });

        expect(screen.getByText('These will be deleted')).toBeTruthy();
        expect(screen.getByText('They use foods only you can see, so they can’t be shared.')).toBeTruthy();
        expect(screen.getByText('My oat bake')).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: 'My oat bake' })).toBeNull();
        expect(screen.getByRole('checkbox', { name: 'Soup' })).toBeTruthy();
    });

    it('with every private recipe blocked, the "everything will be deleted" line stands', () => {
        renderDialog({ blockedRecipes: [makeDonatableRecipe({ id: 'b', title: 'My oat bake' })] });

        expect(screen.getByText('You have no private recipes to publish. Everything will be deleted.')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('adds nothing when no recipe holds a private food', () => {
        renderDialog({ donatableRecipes: [makeDonatableRecipe()] });

        expect(screen.queryByText('These will be deleted')).toBeNull();
    });
});

describeNativeFooter({
    name: 'AccountEraseDialog',
    layout: { sideBySideFrom: 400, shares: 'content' },
    order: ['Cancel', 'Erase my data'],
    renderAt: (textScale) => {
        renderWithTamagui(
            <AccountEraseDialog
                open
                donatableRecipes={[]}
                selectedRecipeIds={[]}
                onToggleRecipe={noop}
                phrase="ERASE MY DATA"
                onPhraseChange={noop}
                onConfirm={noop}
                onCancel={noop}
            />,
            'light',
            textScale,
        );
    },
});
