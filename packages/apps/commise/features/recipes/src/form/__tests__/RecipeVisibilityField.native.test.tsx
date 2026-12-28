/**
 * Native component tests for "Who can see it", `RecipeVisibilityField.native` (`docs/design/uiOverhaul/buildSpec.md`
 * §7.7 item 2), rendered through react-native-web under jsdom. Mirrors `RecipeVisibilityField.test.tsx`, plus both
 * colour schemes.
 *
 * Moved here from `recipeFieldGroups.native.test.tsx`, whose visibility block pinned the wizard-era switch.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { render, resolvedColour, resolvedStyle } from '@commise/ui/testing/tamagui';
import { fireEvent } from '@testing-library/dom';
import { useState, type FC } from 'react';

import { role, roleDark } from '@commise/ui/colors';
import { rgb, systemScheme } from '@commise/ui/testing/system-color-scheme';

/** The accessibility events the field sends: `sendAccessibilityEvent(node, 'focus')` moves the screen-reader cursor. */
const focusMoved = vi.hoisted(() => vi.fn());

/** What each radio card hands a screen reader, by its role and visible title: react-native-web drops most of it. */
const handed = vi.hoisted(
    () =>
        new Map<
            string,
            {
                readonly disabled: boolean | undefined;
                readonly nativelyDisabled: boolean | undefined;
                readonly hint: string | undefined;
                readonly label: string | undefined;
            }
        >(),
);

vi.mock('react-native', async (importOriginal) => {
    const { withSystemScheme } = await import('@commise/ui/testing/system-color-scheme');
    const { createElement } = await import('react');
    const actual = withSystemScheme(await importOriginal<typeof import('react-native')>());

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: focusMoved },
        Pressable: (props: import('react-native').PressableProps) => {
            if (props.role === 'radio') {
                handed.set(String(props.accessibilityLabel ?? ''), {
                    disabled: props.accessibilityState?.disabled,
                    nativelyDisabled: props.disabled === null ? undefined : props.disabled,
                    hint: props.accessibilityHint,
                    label: props.accessibilityLabel,
                });
            }

            return createElement(actual.Pressable, props);
        },
    };
});

import type { PaidFeatureState } from '@commise/features-account';
import { RecipeSourceType, type RecipeVisibility } from '@kitchensink/recipe-core';
import { heldVisibility } from '../../actions/privateGate.js';
import {
    privateRuleForDraft,
    recipePrivateRefusalOf,
    type RecipePrivateFacts,
} from '../../actions/recipePrivateGate.js';
// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { recipeActionMessages } from '../../actions/messages.js';
import type { PublicRefusal } from '../../actions/publicRefusal.js';
import { editorMessages } from '../../editor/messages.js';
import { RecipeVisibilityField } from '../RecipeVisibilityField.native.js';
import { defaultRecipeFormValues, type RecipeFormValues } from '../values.js';

const v = editorMessages.en.visibility;
const PRO_BADGE = /^Pro$/u;

afterEach(() => {
    handed.clear();
    focusMoved.mockClear();
    cleanup();
    systemScheme.current = null;
});

interface HarnessProps {
    readonly initial?: RecipeFormValues;
    /** The paid-feature state. Without `facts`, the recipe is under the SLOTS rule with an unknown standing. */
    readonly paidFeatures: PaidFeatureState;
    /** The recipe's private facts, to exercise a given standing or rule. */
    readonly facts?: RecipePrivateFacts;
    /** What the server held when the editor opened; defaults to the initial draft's visibility. */
    readonly saved?: RecipeVisibility;
    readonly onChange?: (next: RecipeFormValues) => void;
    readonly onPremiumRequired?: () => void;
    /**
     * What the host's confirm does. Defaults to a confirm the cook accepts, so a case can follow the choice through:
     * the draft becomes Public, as the host's Make public makes it.
     */
    readonly onConfirmPublic?: () => void;
    /** What "Make a private recipe public" / "Delete a private recipe" do from the full refusal. */
    readonly onFreeASlot?: () => void;
    /** Why Public is refused for the draft (`publicRefusalOf`): the field says that reason's line. Absent is `none`. */
    readonly publicRefusal?: PublicRefusal;
    /** The passive line the host gives when no sheet will ask. */
    readonly confirmLine?: string;
}

/** The host's wiring, as `usePrivateChoice` hands it over: the field decides from what the cook may still keep. */
const Harness: FC<HarnessProps> = ({
    initial,
    paidFeatures,
    facts: givenFacts,
    saved,
    onChange,
    onPremiumRequired,
    onConfirmPublic,
    onFreeASlot,
    publicRefusal,
    confirmLine,
}) => {
    const facts: RecipePrivateFacts = givenFacts ?? {
        rule: 'slots',
        standing: { kind: 'unknown' },
        state: paidFeatures,
    };
    const [values, setValues] = useState(initial ?? defaultRecipeFormValues());
    const [opened] = useState(saved ?? values.visibility);

    const change = (next: RecipeFormValues): void => {
        setValues(next);
        onChange?.(next);
    };

    return (
        <RecipeVisibilityField
            values={values}
            facts={facts}
            heldVisibility={heldVisibility(opened, values.visibility)}
            privateRefusal={recipePrivateRefusalOf(facts)}
            onFreeASlot={onFreeASlot ?? (() => undefined)}
            {...(onPremiumRequired === undefined ? {} : { onPremiumRequired })}
            onConfirmPublic={onConfirmPublic ?? (() => change({ ...values, visibility: 'public' }))}
            onChange={change}
            publicRefusal={publicRefusal ?? 'none'}
            {...(confirmLine === undefined ? {} : { confirmLine })}
        />
    );
};

/**
 * A card by its title. Its accessible name is its whole text — title, hint and, when shown, the badge — which jsdom joins
 * with no space (it lays nothing out), so the names are matched as runs of words rather than as one sentence.
 */
const radio = (title: string): HTMLElement => screen.getByRole('radio', { name: new RegExp(`^${title}`, 'u') });

/** A card's frame: the themed view inside the radio that owns the press, which carries the border and the fill. */
const frameOf = (title: string): HTMLElement => {
    const frame = radio(title).firstElementChild;

    if (!(frame instanceof HTMLElement)) {
        throw new Error(`The ${title} card has no frame.`);
    }

    return frame;
};

describe('RecipeVisibilityField (native)', () => {
    it('is a radio group named "Who can see it" of Public and Private, Public chosen by default', () => {
        render(<Harness paidFeatures="granted" />);

        const group = screen.getByRole('radiogroup', { name: v.legend });

        expect(within(group).getAllByRole('radio')).toHaveLength(2);
        expect(radio(v.public).getAttribute('aria-checked')).toBe('true');
        expect(radio(v.private).getAttribute('aria-checked')).toBe('false');
        expect(screen.getByRole('radio', { name: new RegExp(`^${v.public}\\s*${v.publicHint}$`, 'u') })).toBeTruthy();
        expect(screen.getByRole('radio', { name: new RegExp(`^${v.private}\\s*${v.privateHint}$`, 'u') })).toBeTruthy();
    });

    it.each(['light', 'dark'] as const)('paints the chosen card in the selected fill in the %s scheme', (scheme) => {
        systemScheme.current = scheme;
        render(<Harness paidFeatures="granted" />);
        const theme = scheme === 'dark' ? roleDark : role;

        expect(resolvedColour(frameOf(v.public), 'backgroundColor')).toBe(rgb(theme.selectedFill));
        expect(resolvedColour(frameOf(v.private), 'backgroundColor')).toBe(rgb(theme.paper));
        expect(resolvedStyle(frameOf(v.public), 'minHeight')).toBe('56px');
    });

    it('a granted cook chooses Private, and back', () => {
        const onChange = vi.fn();
        render(<Harness paidFeatures="granted" onChange={onChange} />);

        fireEvent.click(radio(v.private));
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'private' }));
        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');

        fireEvent.click(radio(v.public));
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('a granted cook makes a private recipe public at once, with no confirm', () => {
        const onChange = vi.fn();
        const onConfirmPublic = vi.fn();
        render(
            <Harness
                initial={{ ...defaultRecipeFormValues(), visibility: 'private' }}
                paidFeatures="granted"
                onChange={onChange}
                onConfirmPublic={onConfirmPublic}
            />,
        );

        fireEvent.click(radio(v.public));

        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
        expect(onConfirmPublic).not.toHaveBeenCalled();
    });

    it.each(['hidden', 'loading'] as const)(
        '⛔ with paid features %s, the Public card says nothing about cost (public is never final)',
        (state) => {
            render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures={state} />);

            expect(
                screen.getByRole('radio', { name: new RegExp(`^${v.public}\\s*${v.publicHint}$`, 'u') }),
            ).toBeTruthy();
        },
    );

    // ── Plan 2026-10-14-009 D14: the field under each paid-feature state.
    it('under upsell, no card carries a Pro badge, a recipe already private included', () => {
        render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures="upsell" />);

        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('under hidden, a recipe already private stays private and Public is at once', () => {
        const onChange = vi.fn();
        render(
            <Harness
                initial={{ ...defaultRecipeFormValues(), visibility: 'private' }}
                paidFeatures="hidden"
                onChange={onChange}
            />,
        );

        expect(screen.queryByText(PRO_BADGE)).toBeNull();

        fireEvent.click(radio(v.public));
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
    });

    it('under granted, no note says what going public costs', () => {
        render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures="granted" />);

        expect(screen.queryByText(v.publicFrees)).toBeNull();
    });
});

describe('RecipeVisibilityField (native) - private slots (ADR-0073)', () => {
    const OPEN = { kind: 'open', used: 38, limit: 50, left: 12 } as const;
    const FULL = { kind: 'full', used: 50, limit: 50 } as const;
    const slots = (
        standing: RecipePrivateFacts['standing'],
        state: PaidFeatureState = 'upsell',
    ): RecipePrivateFacts => ({ rule: 'slots', standing, state });
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;

    it('REWRITTEN for ADR-0077 section 6: an imported public-web recipe gets the slots line and an offered Private, no Pro badge', () => {
        const facts: RecipePrivateFacts = {
            rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null),
            standing: OPEN,
            state: 'upsell',
        };
        render(<Harness paidFeatures="upsell" facts={facts} />);

        expect(screen.getByText('12 of 50 private slots left')).toBeTruthy();
        expect(handed.get('Private')?.disabled).not.toBe(true);
        expect(screen.queryByText(PRO_BADGE)).toBeNull();

        fireEvent.click(radio(v.private));

        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
    });

    it('shows "N of 50 private slots left" where Private is chosen from', () => {
        render(<Harness paidFeatures="upsell" facts={slots(OPEN)} />);

        expect(screen.getByText('12 of 50 private slots left')).toBeTruthy();
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('choosing Private applies it and then says it uses 1 slot, with what is left after it', () => {
        render(<Harness paidFeatures="upsell" facts={slots(OPEN)} />);

        fireEvent.click(radio(v.private));

        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
        expect(screen.getByText('This recipe uses 1 slot. 11 of 50 left after it.')).toBeTruthy();
    });

    it('Pro shows no count at all', () => {
        render(<Harness paidFeatures="granted" facts={slots({ kind: 'unlimited' }, 'granted')} />);

        expect(screen.queryByText(/private slots/u)).toBeNull();
    });

    it('says it is checking while the standing loads, and still lets the cook choose Private', () => {
        const onChange = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots({ kind: 'loading' })} onChange={onChange} />);

        expect(screen.getByText(v.slotsLoading)).toBeTruthy();

        fireEvent.click(radio(v.private));

        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }));
    });

    it('⛔ with every slot used, Private is refused with the total, and choosing it changes nothing', () => {
        const onChange = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots(FULL)} onChange={onChange} />);

        expect(screen.getByText('Not available. All 50 of your private slots are in use.')).toBeTruthy();

        fireEvent.click(radio(v.private));

        expect(onChange).not.toHaveBeenCalled();
        expect(radio(v.public).getAttribute('aria-checked')).toBe('true');
    });

    it('the refusal offers three ways forward - make one public, delete one, take Pro - each described', () => {
        render(<Harness paidFeatures="upsell" facts={slots(FULL)} />);

        // The title names the ways (a heading, not a labelled group: nativeContainerNames.md N1), and they are the only buttons.
        expect(screen.getByRole('heading', { name: v.waysTitle })).toBeTruthy();
        expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
            `${v.wayMakePublic}${v.wayMakePublicDetail}`,
            `${v.wayDelete}${v.wayDeleteDetail}`,
            `${v.wayPremium}${v.wayPremiumDetail}`,
        ]);
    });

    it('"Make a private recipe public" and "Delete a private recipe" both take the cook to their recipes; Pro opens the upsell', () => {
        const onFreeASlot = vi.fn();
        const onPremiumRequired = vi.fn();
        render(
            <Harness
                paidFeatures="upsell"
                facts={slots(FULL)}
                onFreeASlot={onFreeASlot}
                onPremiumRequired={onPremiumRequired}
            />,
        );

        fireEvent.click(screen.getByRole('button', { name: new RegExp(v.wayMakePublic, 'u') }));
        fireEvent.click(screen.getByRole('button', { name: new RegExp(v.wayDelete, 'u') }));
        expect(onFreeASlot).toHaveBeenCalledTimes(2);
        expect(onPremiumRequired).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: new RegExp(v.wayPremium, 'u') }));
        expect(onPremiumRequired).toHaveBeenCalledTimes(1);
    });

    it.each(['hidden', 'loading'] as const)('⛔ offers no Pro way when paid features are %s', (state) => {
        render(<Harness paidFeatures={state} facts={slots(FULL, state)} />);

        expect(screen.queryByRole('button', { name: new RegExp(v.wayPremium, 'u') })).toBeNull();
        expect(screen.getAllByRole('button')).toHaveLength(2);
    });

    it('a recipe already private shows no refusal and no ways, even with every slot used: it holds its own', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={slots(FULL)} />);

        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
        expect(screen.queryByRole('heading', { name: v.waysTitle })).toBeNull();
    });

    it('⛔ a private recipe made public says it frees a slot, and asks to confirm first', () => {
        const onConfirmPublic = vi.fn();
        const onChange = vi.fn();
        render(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="upsell"
                facts={slots(OPEN)}
                onConfirmPublic={onConfirmPublic}
                onChange={onChange}
            />,
        );

        expect(screen.getByText(v.publicFrees)).toBeTruthy();

        fireEvent.click(radio(v.public));

        expect(onConfirmPublic).toHaveBeenCalledTimes(1);
        expect(onChange).not.toHaveBeenCalled();
    });
});

describe('RecipeVisibilityField (native) - a book or paid-site recipe (private only)', () => {
    const REASON = recipeActionMessages.en.publicRefusal.policyBook;
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;
    const privateOnly = (state: PaidFeatureState = 'upsell'): RecipePrivateFacts => ({
        rule: 'privateOnly',
        standing: { kind: 'open', used: 10, limit: 50, left: 40 },
        state,
    });

    it('⛔ shows Public refused: dimmed to a screen reader but NOT natively disabled, the reason as its hint', () => {
        render(
            <Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={privateOnly()} publicRefusal="policy.book" />,
        );

        // What a device is handed: dimmed, still focusable (no `disabled` prop), named by its title, described by the reason.
        expect(handed.get('Public')).toEqual({
            disabled: true,
            nativelyDisabled: undefined,
            hint: REASON,
            label: 'Public',
        });
        // The reason is also drawn as text, once.
        expect(within(radio(v.public)).getAllByText(REASON)).toHaveLength(1);
    });

    it('⛔ choosing the refused Public changes nothing and asks for no confirm', () => {
        const onChange = vi.fn();
        const onConfirmPublic = vi.fn();
        render(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="upsell"
                facts={privateOnly()}
                publicRefusal="policy.book"
                onChange={onChange}
                onConfirmPublic={onConfirmPublic}
            />,
        );

        fireEvent.click(radio(v.public));

        expect(onChange).not.toHaveBeenCalled();
        expect(onConfirmPublic).not.toHaveBeenCalled();
        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
    });

    it('says the same with paid features hidden', () => {
        render(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="hidden"
                facts={privateOnly('hidden')}
                publicRefusal="policy.book"
            />,
        );

        expect(within(radio(v.public)).getByText(REASON)).toBeTruthy();
    });

    it('⛔ Public is NOT refused for a recipe the cook wrote', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={{ ...privateOnly(), rule: 'slots' }} />);

        expect(radio(v.public).getAttribute('aria-disabled')).toBeNull();
        expect(screen.queryByText(REASON)).toBeNull();
    });
});

describe('RecipeVisibilityField (native) - over the limit after a downgrade', () => {
    const OVER = { kind: 'full', used: 60, limit: 50 } as const;
    const AT = { kind: 'full', used: 50, limit: 50 } as const;
    const SENTENCE =
        'You have 60 private recipes and 50 private slots. They stay private. To make another recipe private, first bring your private recipes under 50.';
    const slots = (standing: RecipePrivateFacts['standing'], state: PaidFeatureState): RecipePrivateFacts => ({
        rule: 'slots',
        standing,
        state,
    });

    it('says what the cook holds, that it stays private, and what to do', () => {
        render(<Harness paidFeatures="upsell" facts={slots(OVER, 'upsell')} />);

        expect(screen.getByText(SENTENCE)).toBeTruthy();
    });

    it('⛔ offers About Pro where paid features are shown, and it opens the upsell', () => {
        const onPremiumRequired = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots(OVER, 'upsell')} onPremiumRequired={onPremiumRequired} />);

        fireEvent.click(screen.getByRole('button', { name: 'About Pro' }));

        expect(onPremiumRequired).toHaveBeenCalledOnce();
    });

    it.each(['hidden', 'loading'] as const)('⛔ offers no Pro link when paid features are %s', (state) => {
        render(<Harness paidFeatures={state} facts={slots(OVER, state)} />);

        expect(screen.getByText(SENTENCE)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Pro/u })).toBeNull();
    });

    it('is not said at exactly the limit', () => {
        render(<Harness paidFeatures="upsell" facts={slots(AT, 'upsell')} />);

        expect(screen.queryByText(/They stay private/u)).toBeNull();
    });
});

/**
 * ADR-0095: the passive line under the Public card, and the held note. The line is drawn only when the host gives it (the
 * host gives it exactly when no sheet will ask), and a held recipe refuses Public with its own note and no line.
 */
describe('RecipeVisibilityField (native) - the passive line and the held note (ADR-0095)', () => {
    const LINE =
        'By making this public, you confirm it’s your own recipe in your own words, or that you have the right to share it.';
    const facts: RecipePrivateFacts = { rule: 'slots', standing: { kind: 'unknown' }, state: 'granted' };
    const fieldWith = (extra: { readonly confirmLine?: string; readonly publicRefusal?: PublicRefusal }) => (
        <RecipeVisibilityField
            values={{ ...defaultRecipeFormValues(), visibility: 'public' }}
            facts={facts}
            heldVisibility="public"
            privateRefusal={recipePrivateRefusalOf(facts)}
            onFreeASlot={() => undefined}
            onConfirmPublic={() => undefined}
            onChange={() => undefined}
            publicRefusal="none"
            {...extra}
        />
    );

    it('draws the line when the host gives it', () => {
        render(fieldWith({ confirmLine: LINE }));

        expect(screen.getByText(LINE)).toBeTruthy();
    });

    it('draws no line when the host gives none', () => {
        render(fieldWith({}));

        expect(screen.queryByText(LINE)).toBeNull();
    });

    it('a held recipe refuses Public with the held note and draws no line', () => {
        render(fieldWith({ confirmLine: LINE, publicRefusal: 'sourceConflict' }));

        expect(screen.queryByText(LINE)).toBeNull();
        expect(screen.getByText(recipeActionMessages.en.publicRefusal.sourceConflict)).toBeTruthy();
    });
});

/**
 * The designer's approval fixes. A Public card that cannot be chosen LOOKS unavailable (a muted border and a muted title: the opaque muted role,
 * no opacity, `colors.ts` rule 3) while its reason stays at the full secondary colour; and after the cook removes a saved
 * source, the screen-reader cursor goes to the group's first card, which reads the note.
 */
describe('RecipeVisibilityField (native) - an unavailable Public card and the focus signal', () => {
    const facts: RecipePrivateFacts = { rule: 'slots', standing: { kind: 'unknown' }, state: 'granted' };
    const fieldWith = (extra: { readonly publicRefusal?: PublicRefusal; readonly focusSignal?: number }) => (
        <RecipeVisibilityField
            values={{ ...defaultRecipeFormValues(), visibility: 'private' }}
            facts={facts}
            heldVisibility="private"
            privateRefusal={recipePrivateRefusalOf(facts)}
            onFreeASlot={() => undefined}
            onConfirmPublic={() => undefined}
            onChange={() => undefined}
            publicRefusal="none"
            {...extra}
        />
    );

    /** Every opacity below 1 from a node up to the group of cards: an ancestor's dims the node as much as its own does. */
    const dimmedAncestry = (node: HTMLElement): readonly string[] => {
        const found: string[] = [];

        for (
            let at: HTMLElement | null = node;
            at !== null && at.getAttribute('role') !== 'radiogroup';
            at = at.parentElement
        ) {
            const opacity = resolvedStyle(at, 'opacity');

            if (opacity !== '' && Number(opacity) !== 1) {
                found.push(opacity);
            }
        }

        return found;
    };

    it.each(['light', 'dark'] as const)(
        '⛔ draws the held Public as unavailable in the %s scheme: a muted border, a muted title, no opacity, the note at full strength',
        (scheme) => {
            systemScheme.current = scheme;
            const theme = scheme === 'dark' ? roleDark : role;
            render(fieldWith({ publicRefusal: 'sourceConflict' }));

            expect(resolvedColour(frameOf(v.public), 'borderTopColor')).toBe(rgb(theme.lineDivider));
            // Private is the chosen card, so it keeps the selected edge.
            expect(resolvedColour(frameOf(v.private), 'borderTopColor')).toBe(rgb(theme.selectedEdge));
            // The opaque muted role, never an alpha (`colors.ts` rule 3): the colour changes, the opacity does not.
            expect(resolvedColour(screen.getByText(v.public), 'color')).toBe(rgb(theme.inkMuted));
            expect(resolvedColour(screen.getByText(v.private), 'color')).toBe(rgb(theme.ink));
            expect(dimmedAncestry(screen.getByText(v.public))).toStrictEqual([]);
            // Still unavailable to a screen reader, and still not natively disabled.
            expect(handed.get(v.public)).toMatchObject({ disabled: true, nativelyDisabled: undefined });
            // The reason is the one thing on the card that must stay readable.
            expect(
                resolvedColour(screen.getByText(recipeActionMessages.en.publicRefusal.sourceConflict), 'color'),
            ).toBe(rgb(theme.inkMuted));
            expect(
                dimmedAncestry(screen.getByText(recipeActionMessages.en.publicRefusal.sourceConflict)),
            ).toStrictEqual([]);
        },
    );

    it('draws a Public that can be chosen at full strength', () => {
        render(fieldWith({}));

        expect(resolvedColour(frameOf(v.public), 'borderTopColor')).toBe(rgb(role.lineControl));
        expect(resolvedColour(screen.getByText(v.public), 'color')).toBe(rgb(role.ink));
    });

    it("moves the screen-reader cursor to the group's first card when the signal advances", () => {
        const { rerender } = render(fieldWith({ focusSignal: 0 }));

        expect(focusMoved).not.toHaveBeenCalled();

        rerender(fieldWith({ focusSignal: 1 }));

        expect(focusMoved).toHaveBeenCalledExactlyOnceWith(radio(v.public), 'focus');
    });

    it('moves nothing on first render, whatever the signal holds', () => {
        render(fieldWith({ focusSignal: 3 }));

        expect(focusMoved).not.toHaveBeenCalled();
    });
});

/**
 * Board P6 (plan makePublicRefusalNotice U3, KTD-5; designer DF-3 and "Redteam fixes"): the editor's Public card says the SAME
 * reason line the recipe page says, for every reason, including "From another person", whose rule is slots. The card is
 * dimmed but focusable, described by the reason alone, never a live region, and pressing it changes nothing.
 */
describe('RecipeVisibilityField (native) - the reason on the refused Public card (P6)', () => {
    const CONFIRM = 'By making this public, you confirm it is your own recipe.';
    const lines = recipeActionMessages.en.publicRefusal;
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;

    it('⛔ both cards refused: Public says the reason, Private says its slots note and offers the ways forward', () => {
        const facts: RecipePrivateFacts = {
            rule: 'privateOnly',
            standing: { kind: 'full', used: 50, limit: 50 },
            state: 'upsell',
        };
        render(<Harness paidFeatures="upsell" facts={facts} publicRefusal="policy.webPage" confirmLine={CONFIRM} />);

        expect(handed.get('Public')).toMatchObject({ disabled: true, hint: lines.policyWebPage });
        expect(screen.getByText('Not available. All 50 of your private slots are in use.')).toBeTruthy();
        expect(screen.getByText(v.wayMakePublic)).toBeTruthy();
        expect(screen.getByText(v.wayDelete)).toBeTruthy();
        // The host gives a passive line; with Public refused it is never drawn.
        expect(screen.queryByText(CONFIRM)).toBeNull();
    });

    it.each([
        ['fromPerson', lines.fromPerson],
        ['unrecognised', lines.unrecognised],
        ['policy.webPage', lines.policyWebPage],
        ['policy.book', lines.policyBook],
        ['policy.paidSite', lines.policyPaidSite],
        ['sourceConflict', lines.sourceConflict],
    ] as const)('%s: Public is refused, hinted by that line, drawn once, not natively disabled', (reason, line) => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal={reason} />);

        expect(handed.get('Public')).toEqual({
            disabled: true,
            nativelyDisabled: undefined,
            hint: line,
            label: 'Public',
        });
        expect(within(radio(v.public)).getAllByText(line)).toHaveLength(1);
        expect(screen.getByText(line).closest('[aria-live]')).toBeNull();
    });

    // Designer, 2026-11-17: the reason read as part of "Anyone can find it in Discover". The lock parts the two, and the
    // hint, which is not true of a card that cannot be chosen, goes.
    it('⛔ a refused card draws the lock before its reason, hidden from a screen reader, and no hint', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal="policy.webPage" />);

        const lock = radio(v.public).querySelector('[data-icon-name="lock"]');
        const reason = within(radio(v.public)).getByText(lines.policyWebPage);

        expect(lock?.closest('[aria-hidden="true"]')).toBeTruthy();
        expect(lock?.compareDocumentPosition(reason)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(within(radio(v.public)).queryByText(v.publicHint)).toBeNull();
    });

    it('⛔ a card that can be chosen draws its hint and no lock', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal="policy.webPage" />);

        expect(radio(v.private).querySelector('[data-icon-name]')).toBeNull();
        expect(within(radio(v.private)).getByText(v.privateHint)).toBeTruthy();
    });

    it('⛔ a "From another person" recipe (rule slots) refuses Public, and pressing it changes nothing and asks no confirm', () => {
        const onChange = vi.fn();
        const onConfirmPublic = vi.fn();
        render(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="upsell"
                publicRefusal="fromPerson"
                onChange={onChange}
                onConfirmPublic={onConfirmPublic}
            />,
        );

        fireEvent.click(radio(v.public));

        expect(onChange).not.toHaveBeenCalled();
        expect(onConfirmPublic).not.toHaveBeenCalled();
        expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
    });

    it('none: Public is offered, with no reason', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal="none" />);

        expect(radio(v.public).getAttribute('aria-disabled')).toBeNull();
        expect(screen.queryByText(/This recipe stays private/u)).toBeNull();
    });

    it.each(['fromPerson', 'policy.webPage'] as const)(
        'both cards refused (%s, no private slot left): the reason on Public, the slots note on Private, and the ways forward',
        (reason) => {
            render(
                <Harness
                    initial={{ ...defaultRecipeFormValues(), visibility: 'public' }}
                    paidFeatures="upsell"
                    publicRefusal={reason}
                    facts={{ rule: 'slots', standing: { kind: 'full', used: 50, limit: 50 }, state: 'upsell' }}
                />,
            );

            expect(
                within(radio(v.public)).getByText(reason === 'fromPerson' ? lines.fromPerson : lines.policyWebPage),
            ).toBeTruthy();
            expect(radio(v.private).getAttribute('aria-checked')).toBe('true');
            expect(
                within(radio(v.private)).getByText('Not available. All 50 of your private slots are in use.'),
            ).toBeTruthy();
            expect(screen.getByText(v.wayMakePublic)).toBeTruthy();
            expect(screen.getByText(v.wayDelete)).toBeTruthy();
        },
    );
});
