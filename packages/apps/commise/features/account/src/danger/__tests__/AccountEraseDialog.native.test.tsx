/**
 * Native component tests for the account-ERASURE dialog (CR-002 / U4b), rendered via react-native-web under
 * jsdom. Mirrors the web leaf across every branch — closed, open (irreversibility + closure distinction), the
 * donate election (loading / error / empty / populated + toggle), the phrase gate (disabled until the exact
 * phrase, and while submitting), confirm/cancel, and the B17 failure surface — so the two platform renders
 * can't drift on behaviour or the destructive gate.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { MODAL_CLOSE_EVENT } from '@commise/ui/testing/modal-close-event';
import { createElement, type ComponentProps, type ComponentType } from 'react';
import type {
    ColorSchemeName,
    KeyboardAvoidingView as KeyboardAvoidingViewType,
    Modal as ModalType,
} from 'react-native';
import { role, roleDark } from '@commise/ui/colors';
import { describeNativeFooter } from '@commise/ui/testing/dialog-actions-footer-native';
import { pillOf } from '@commise/ui/testing/button-pill';
import { rgb, systemScheme } from '@commise/ui/testing/system-color-scheme';

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { AccountEraseDialog } from '../AccountEraseDialog.native.js';
import { accountDangerMessages } from '../messages.js';
import { said, seenLine } from '../__fixtures__/alerts.js';
import { EraseDeletedRecipes } from '../EraseDeletedRecipes.native.js';
import { eraseElectionParts } from '../eraseElectionParts.js';
import { EraseDonateList } from '../EraseDonateList.native.js';
import { EraseDonateSection } from '../EraseDonateSection.native.js';
import { EraseRecipesFailed } from '../EraseRecipesFailed.native.js';
import { EraseRecipesWait } from '../EraseRecipesWait.native.js';
import type { AccountEraseDialogProps, DonatableRecipe } from '../model.js';
import { makeCancel, makeConfirm, makeDonatableRecipe, makeFailure } from '../__fixtures__/index.js';
import { render, renderWithTamagui, resolvedColour } from '@commise/ui/testing/tamagui';

const PHRASE = 'ERASE MY DATA';

// The window's last props, so a row can raise Android Back (`onRequestClose`): react-native-web raises none.
const windowProps = vi.hoisted(() => ({ last: undefined as ComponentProps<typeof ModalType> | undefined }));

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
        Modal: (props: ComponentProps<typeof ModalType>) => {
            windowProps.last = props;

            return createElement(actual.Modal, props);
        },
        KeyboardAvoidingView: (props: ComponentProps<typeof KeyboardAvoidingViewType>) =>
            createElement('div', { 'data-keyboard-avoider': true }, createElement(actual.KeyboardAvoidingView, props)),
    });
});

const ERROR = accountDangerMessages.en.erase.error;
const WARNING = 'Your recipes didn’t load. If you erase now, all your private recipes are deleted.';

afterEach(() => {
    cleanup();
    systemScheme.current = null;
});

const noop = () => undefined;

/** The choice to keep recipes public, as a host nests it. */
const donate = (recipes: readonly DonatableRecipe[]) => (
    <EraseDonateSection>
        <EraseDonateList recipes={recipes} selectedRecipeIds={[]} onToggleRecipe={noop} />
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

describe('AccountEraseDialog (native) — phrase gate', () => {
    it('disables confirm while the flow does not allow it, whatever is typed', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm() });

        expect(screen.getByRole('button', { name: 'Erase my data' }).getAttribute('aria-disabled')).toBe('true');
    });

    it('enables confirm once the flow allows it', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ disabled: false }) });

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
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ disabled: false, onPress: onConfirm }) });

        fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('does not confirm while the phrase gate is unsatisfied', () => {
        const onConfirm = vi.fn();
        renderDialog({ phrase: '', confirm: makeConfirm({ onPress: onConfirm }) });

        fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('cancels via the Cancel control', () => {
        const onCancel = vi.fn();
        renderDialog({ cancel: makeCancel({ onPress: onCancel }) });

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    /**
     * ⛔ NO DISMISSAL MID-ERASURE, as on web. A dismissal unmounts the flow that chains the account leg and the
     * sign-out off the recipe leg's answer. The hardware-back path (`onRequestClose`) follows the same rule.
     */
    it('⛔ Cancel does not dismiss while erasing', () => {
        const onCancel = vi.fn();
        renderDialog({
            phrase: PHRASE,
            confirm: makeConfirm({ busy: true }),
            cancel: makeCancel({ disabled: true, onPress: onCancel }),
        });

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Cancel' }).getAttribute('aria-disabled')).toBe('true');
    });

    it('cancels once on a close request', () => {
        const onCancel = vi.fn();
        renderDialog({ cancel: makeCancel({ onPress: onCancel }) });

        act(() => {
            windowProps.last?.onRequestClose?.(MODAL_CLOSE_EVENT);
        });

        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('⛔ a close request does not dismiss while erasing', () => {
        const onCancel = vi.fn();
        renderDialog({
            phrase: PHRASE,
            confirm: makeConfirm({ busy: true }),
            cancel: makeCancel({ disabled: true, onPress: onCancel }),
        });

        act(() => {
            windowProps.last?.onRequestClose?.(MODAL_CLOSE_EVENT);
        });

        expect(windowProps.last?.onRequestClose).toBeDefined();
        expect(onCancel).not.toHaveBeenCalled();
    });
});

describe('AccountEraseDialog (native) — submitting / error (B17: no silent stop)', () => {
    it('marks confirm busy and disabled while erasing, even with a valid phrase', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ busy: true }), cancel: makeCancel({ disabled: true }) });

        const confirm = screen.getByRole('button', { name: 'Erase my data' });
        expect(confirm.getAttribute('aria-disabled')).toBe('true');
        expect(screen.getByText('Erasing…')).toBeTruthy();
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

    it('lets the cook leave while a request is busy, when Cancel is allowed', () => {
        const onCancel = vi.fn();
        renderDialog({
            phrase: PHRASE,
            confirm: makeConfirm({ busy: true }),
            cancel: makeCancel({ onPress: onCancel }),
        });
        const cancel = screen.getByRole('button', { name: 'Cancel' });

        fireEvent.click(cancel);

        expect(onCancel).toHaveBeenCalledTimes(1);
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
 * They sit under the scroller while the card has room; the phrase field stays in it. The busy line and the error line
 * that answer a press sit at the end of the content, in the scroller (`AccountEraseDialogFooter.native.test.tsx`), so
 * the footer holds only the two buttons.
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
});

/**
 * A screen reader hears what answers a press (staff review 2026-12-13): the busy line is a polite live region, as
 * ConfirmDialog's is, and the error is an alert. Both sit at the end of the content, in the scroller.
 */
describe('AccountEraseDialog (native) — the answer lines are announced', () => {
    /** Press Erase and let the caller become busy, as one opening of the dialog does. */
    const pressThenBusy = (): void => {
        const props: AccountEraseDialogProps = {
            open: true,
            children: null,
            confirm: makeConfirm({ disabled: false }),
            cancel: makeCancel(),
            alert: { line: '', occurrence: 0 },
            announcement: '',
            phrase: PHRASE,
            onPhraseChange: noop,
        };
        const { rerender } = render(<AccountEraseDialog {...props} />);

        fireEvent.click(screen.getByRole('button', { name: 'Erase my data' }));
        rerender(<AccountEraseDialog {...props} confirm={makeConfirm({ busy: true })} />);
    };

    it('says the busy line politely after a press', () => {
        pressThenBusy();

        expect(screen.getByText('Erasing…').closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    });

    // A region that mounts with its text speaks at the opening on iOS.
    it('does not speak the busy line of a dialog that opens while a request runs', () => {
        renderDialog({ phrase: PHRASE, confirm: makeConfirm({ busy: true }), cancel: makeCancel({ disabled: true }) });

        expect(screen.getByText('Erasing…').closest('[aria-live]')).toBeNull();
    });

    it('says the error as an alert', () => {
        renderDialog({ phrase: PHRASE, ...makeFailure(ERROR) });

        expect(said()).toEqual([ERROR]);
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
            renderDialog({ children: donate([]) });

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
            renderDialog({
                children: donate([makeDonatableRecipe({ id: 'r1', title: 'Soup' })]),
                ...makeFailure(ERROR),
            });

            // The title and the error are the house Text, which paints colour through a theme variable, so both are
            // resolved.
            expect(resolvedColour(screen.getByText('Soup'), 'color')).toBe(rgb(colours.ink));
            expect(resolvedColour(seenLine() ?? document.body, 'color')).toBe(rgb(colours.dangerText));
        });
    },
);

describe('AccountEraseDialog (native) — recipes that hold a private food (private foods spec section 8)', () => {
    it('lists them under "These will be deleted" with no control to keep them', () => {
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

        expect(screen.getByText('These will be deleted')).toBeTruthy();
        expect(screen.getByText('It uses foods only you can see, so it can’t be shared.')).toBeTruthy();
        expect(screen.getByText('My oat bake')).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: 'My oat bake' })).toBeNull();
        expect(screen.getByRole('checkbox', { name: 'Soup' })).toBeTruthy();
    });

    it('with every private recipe blocked, says none can be kept and lists them', () => {
        renderDialog({
            children: eraseElectionParts({
                election: {
                    state: 'complete',
                    offered: [],
                    deleted: [
                        {
                            reason: 'privateFood',
                            recipes: [makeDonatableRecipe({ id: 'b', title: 'My oat bake' })],
                        },
                    ],
                    noneKeepable: true,
                },
                selectedRecipeIds: [],
                onToggleRecipe: () => undefined,
                disabled: false,
                lockedLine: null,
            }),
        });

        expect(screen.getByText('None of your private recipes can be kept as they are.')).toBeTruthy();
        expect(screen.queryByText('You have no private recipes to publish. Everything will be deleted.')).toBeNull();
        expect(screen.getByText('My oat bake')).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
    });

    it('adds nothing when no recipe holds a private food', () => {
        renderDialog({ children: <EraseDeletedRecipes groups={[]} /> });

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
                children={null}
                confirm={makeConfirm()}
                cancel={makeCancel()}
                alert={{ line: '', occurrence: 0 }}
                announcement=""
                phrase="ERASE MY DATA"
                onPhraseChange={noop}
            />,
            'light',
            textScale,
        );
    },
});

describe('AccountEraseDialog (native) — waiting for the recipes', () => {
    const WAIT = 'You can erase your data once your recipes have loaded.';
    const READY = 'Your recipes have loaded. You can erase your data now.';

    it('says why the confirm action waits', () => {
        renderDialog({ children: <EraseRecipesWait loaded={0} />, waitLine: WAIT });

        // One is the line beside the buttons, one is only heard.
        const said = screen.getAllByText(WAIT);
        expect(said.map((node) => node.closest('[aria-live]') !== null)).toHaveLength(2);
        expect(said.map((node) => node.closest('[aria-live]') !== null)).toEqual(expect.arrayContaining([false, true]));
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
        const region = Array.from(document.body.querySelectorAll('[aria-live], [role="status"]')).find(
            (node) => node.textContent === WAIT,
        );

        rerender(<AccountEraseDialog {...props} waitLine={WARNING} />);

        expect(region?.textContent).toBe(WARNING);
        // Seen once at the button, heard once from the region that held the waiting line.
        expect(screen.getAllByText(WARNING)).toHaveLength(2);
        expect(screen.queryByText(READY)).toBeNull();
        expect(screen.getByText(/couldn’t load your recipes/i).closest('[aria-live], [role="status"]')).toBeNull();
    });

    it('shows a failure above the warning', () => {
        renderDialog({ phrase: PHRASE, waitLine: WARNING, ...makeFailure(ERROR) });

        const shown = screen.getAllByText(WARNING).find((node) => node.closest('[aria-live]') === null);
        expect(shown).toBeDefined();
        expect(seenLine()?.compareDocumentPosition(shown ?? document.body)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('holds its spoken regions, the failure first, empty, before there is anything to say, and speaks into it', () => {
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
        const regions = Array.from(document.body.querySelectorAll('[aria-live], [role="status"]'));
        expect(regions.map((node) => node.textContent)).toEqual(['', '', '']);

        rerender(<AccountEraseDialog {...props} waitLine={WAIT} />);
        expect(regions.map((node) => node.textContent)).toEqual(['', '', WAIT]);

        rerender(<AccountEraseDialog {...props} announcement={READY} />);
        expect(regions.map((node) => node.textContent)).toEqual(['', '', READY]);
    });

    it('says nothing while there is no wait', () => {
        renderDialog();

        expect(screen.queryByText(WAIT)).toBeNull();
        expect(screen.queryByText(READY)).toBeNull();
    });
});

describe('AccountEraseDialog (native) — the deleted groups', () => {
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
