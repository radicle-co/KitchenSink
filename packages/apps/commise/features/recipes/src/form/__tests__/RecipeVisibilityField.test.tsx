// @vitest-environment jsdom
/**
 * Component tests for the web "Who can see it" field, `RecipeVisibilityField` (`docs/design/uiOverhaul/buildSpec.md`
 * §7.7 item 2): a radio group of two cards. REWRITTEN for ADR-0077 section 6 ("Any cook, using a slot"): there is no
 * premium rule left, so Private is never badged or gated by Pro for any recipe; it works within the cook's private slots.
 *
 * Moved here from `recipeFieldGroups.test.tsx`, whose visibility block pinned the wizard-era "Private recipe" checkbox.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';

import type { PaidFeatureState } from '@commise/features-account';
import { RecipeSourceType, type RecipeVisibility } from '@kitchensink/recipe-core';
import { heldVisibility } from '../../actions/privateGate.js';
import {
    privateRuleForDraft,
    recipePrivateRefusalOf,
    type RecipePrivateFacts,
} from '../../actions/recipePrivateGate.js';
import { recipeActionMessages } from '../../actions/messages.js';
import type { PublicRefusal } from '../../actions/publicRefusal.js';
import { editorMessages } from '../../editor/messages.js';
import { RecipeVisibilityField } from '../RecipeVisibilityField.js';
import { defaultRecipeFormValues, type RecipeFormValues } from '../values.js';

const v = editorMessages.en.visibility;
const PRO_BADGE = /^Pro$/u;

afterEach(cleanup);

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

const radio = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>('radio', { name });

/** The text of everything a control points at with `aria-describedby`, joined. */
const descriptionOf = (element: HTMLElement): string =>
    (element.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim();

describe('RecipeVisibilityField (web)', () => {
    it('is a group named "Who can see it" holding Public and Private, each with its hint', () => {
        render(<Harness paidFeatures="granted" />);

        const group = screen.getByRole('group', { name: v.legend });

        expect(
            within(group)
                .getAllByRole('radio')
                .map((option) => option.getAttribute('value')),
        ).toEqual(['public', 'private']);
        expect(radio(v.public).getAttribute('aria-describedby')).not.toBeNull();
        expect(screen.getByText(v.publicHint).id).toBe(radio(v.public).getAttribute('aria-describedby'));
        expect(screen.getByText(v.privateHint)).toBeTruthy();
    });

    it('keeps today`s default: Public', () => {
        render(<Harness paidFeatures="granted" />);

        expect(radio(v.public).checked).toBe(true);
        expect(radio(v.private).checked).toBe(false);
    });

    it('draws each choice as a card at least 56 px tall, the chosen one in the selected fill', () => {
        render(<Harness paidFeatures="granted" />);

        const publicCard = radio(v.public).closest('label');
        const privateCard = radio(v.private).closest('label');

        expect(publicCard?.className).toContain('min-h-14');
        expect(publicCard?.className).toContain('bg-selected-fill');
        expect(privateCard?.className).toContain('bg-paper');
        expect(privateCard?.className).not.toContain('bg-selected-fill');
    });

    it('a granted cook chooses Private, and back to Public', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(<Harness paidFeatures="granted" onChange={onChange} />);

        await user.click(radio(v.private));
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'private' }));
        expect(radio(v.private).checked).toBe(true);

        await user.click(radio(v.public));
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
    });

    it('shows no Pro badge to a granted cook', () => {
        render(<Harness paidFeatures="granted" />);

        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('a granted cook makes a private recipe public at once, with no confirm', async () => {
        const user = userEvent.setup();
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

        await user.click(radio(v.public));

        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
        expect(onConfirmPublic).not.toHaveBeenCalled();
    });

    it.each(['hidden', 'loading'] as const)(
        '⛔ with paid features %s, the Public card says nothing about cost (public is never final)',
        (state) => {
            render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures={state} />);

            expect(screen.queryByText(/won.t be able|may not be able/u)).toBeNull();
            expect(radio(v.public).getAttribute('aria-describedby')?.split(' ')).toHaveLength(1);
        },
    );

    // ── Plan 2026-10-14-009 D14: the field under each paid-feature state (the host renders the statement leaf instead
    //    when Private is not offered, so these are the states in which this leaf is on screen).
    it('under upsell, no card carries a Pro badge, a recipe already private included', () => {
        render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures="upsell" />);

        expect(radio(v.private).checked).toBe(true);
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('under hidden, a recipe already private stays private and shows no badge or warning', () => {
        render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures="hidden" />);

        expect(radio(v.private).checked).toBe(true);
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
        expect(screen.queryByText(/private again/u)).toBeNull();
    });

    it('under hidden, choosing Public on a private recipe goes public at once - there is no cost to confirm', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        const onConfirmPublic = vi.fn();
        render(
            <Harness
                initial={{ ...defaultRecipeFormValues(), visibility: 'private' }}
                paidFeatures="hidden"
                onChange={onChange}
                onConfirmPublic={onConfirmPublic}
            />,
        );

        await user.click(radio(v.public));

        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: 'public' }));
        expect(onConfirmPublic).not.toHaveBeenCalled();
    });

    it('under granted, no note says what going public costs', () => {
        render(<Harness initial={{ ...defaultRecipeFormValues(), visibility: 'private' }} paidFeatures="granted" />);

        expect(screen.queryByText(v.publicFrees)).toBeNull();
    });
});

describe('RecipeVisibilityField (web) - private slots (ADR-0073)', () => {
    const OPEN = { kind: 'open', used: 38, limit: 50, left: 12 } as const;
    const FULL = { kind: 'full', used: 50, limit: 50 } as const;
    const slots = (
        standing: RecipePrivateFacts['standing'],
        state: PaidFeatureState = 'upsell',
    ): RecipePrivateFacts => ({ rule: 'slots', standing, state });
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;

    it('REWRITTEN for ADR-0077 section 6: an imported public-web recipe gets the slots line and no Pro badge', async () => {
        const user = userEvent.setup();
        const facts: RecipePrivateFacts = {
            rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null),
            standing: OPEN,
            state: 'upsell',
        };
        render(<Harness paidFeatures="upsell" facts={facts} />);

        const line = screen.getByText('12 of 50 private slots left');

        expect(radio(v.private).getAttribute('aria-describedby')?.split(' ')).toContain(line.id);
        expect(radio(v.private).getAttribute('aria-disabled')).toBeNull();
        expect(screen.queryByText(PRO_BADGE)).toBeNull();

        await user.click(radio(v.private));

        expect(radio(v.private).checked).toBe(true);
    });

    it('shows "N of 50 private slots left" where Private is chosen from, described on the choice', () => {
        render(<Harness paidFeatures="upsell" facts={slots(OPEN)} />);

        const line = screen.getByText('12 of 50 private slots left');

        expect(radio(v.private).getAttribute('aria-describedby')?.split(' ')).toContain(line.id);
        expect(screen.queryByText(PRO_BADGE)).toBeNull();
    });

    it('choosing Private applies it and then says it uses 1 slot, with what is left after it', async () => {
        const user = userEvent.setup();
        render(<Harness paidFeatures="upsell" facts={slots(OPEN)} />);

        await user.click(radio(v.private));

        expect(radio(v.private).checked).toBe(true);
        expect(screen.getByText('This recipe uses 1 slot. 11 of 50 left after it.')).toBeTruthy();
    });

    it('Pro shows no count at all', () => {
        render(<Harness paidFeatures="granted" facts={slots({ kind: 'unlimited' }, 'granted')} />);

        expect(screen.queryByText(/private slots/u)).toBeNull();
    });

    it('says it is checking while the standing loads, and still lets the cook choose Private', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots({ kind: 'loading' })} onChange={onChange} />);

        expect(screen.getByText(v.slotsLoading)).toBeTruthy();

        await user.click(radio(v.private));

        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }));
    });

    it('⛔ with every slot used, Private is refused with the total, and choosing it changes nothing', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots(FULL)} onChange={onChange} />);

        const note = screen.getByText('Not available. All 50 of your private slots are in use.');

        expect(radio(v.private).getAttribute('aria-describedby')?.split(' ')).toContain(note.id);

        await user.click(radio(v.private));

        expect(onChange).not.toHaveBeenCalled();
        expect(radio(v.public).checked).toBe(true);
    });

    it('the refusal offers three ways forward - make one public, delete one, take Pro - each described', () => {
        render(<Harness paidFeatures="upsell" facts={slots(FULL)} />);

        const group = screen.getByRole('group', { name: v.waysTitle });

        expect(
            within(group)
                .getAllByRole('button')
                .map((b) => b.textContent),
        ).toEqual([
            `${v.wayMakePublic}${v.wayMakePublicDetail}`,
            `${v.wayDelete}${v.wayDeleteDetail}`,
            `${v.wayPremium}${v.wayPremiumDetail}`,
        ]);
    });

    it('"Make a private recipe public" and "Delete a private recipe" both take the cook to their recipes; Pro opens the upsell', async () => {
        const user = userEvent.setup();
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

        await user.click(screen.getByRole('button', { name: new RegExp(v.wayMakePublic, 'u') }));
        await user.click(screen.getByRole('button', { name: new RegExp(v.wayDelete, 'u') }));
        expect(onFreeASlot).toHaveBeenCalledTimes(2);
        expect(onPremiumRequired).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: new RegExp(v.wayPremium, 'u') }));
        expect(onPremiumRequired).toHaveBeenCalledTimes(1);
    });

    it.each(['hidden', 'loading'] as const)('⛔ offers no Pro way when paid features are %s', (state) => {
        render(<Harness paidFeatures={state} facts={slots(FULL, state)} />);

        expect(screen.queryByRole('button', { name: new RegExp(v.wayPremium, 'u') })).toBeNull();
        expect(screen.getAllByRole('button')).toHaveLength(2);
    });

    it('a downgraded cook over the limit is told the limit', () => {
        render(<Harness paidFeatures="upsell" facts={slots({ kind: 'full', used: 60, limit: 50 })} />);

        expect(screen.getByText('Not available. All 50 of your private slots are in use.')).toBeTruthy();
    });

    it('a recipe already private shows no refusal and no ways, even with every slot used: it holds its own', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={slots(FULL)} />);

        expect(radio(v.private).checked).toBe(true);
        expect(screen.queryByRole('group', { name: v.waysTitle })).toBeNull();
    });

    it('⛔ a private recipe made public says it frees a slot, and asks to confirm first', async () => {
        const user = userEvent.setup();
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

        const note = screen.getByText(v.publicFrees);

        expect(radio(v.public).getAttribute('aria-describedby')?.split(' ')).toContain(note.id);

        await user.click(radio(v.public));

        expect(onConfirmPublic).toHaveBeenCalledTimes(1);
        expect(onChange).not.toHaveBeenCalled();
    });
});

describe('RecipeVisibilityField (web) - a book or paid-site recipe (private only)', () => {
    const REASON = recipeActionMessages.en.publicRefusal.policyBook;
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;
    const privateOnly = (state: PaidFeatureState = 'upsell'): RecipePrivateFacts => ({
        rule: 'privateOnly',
        standing: { kind: 'open', used: 10, limit: 50, left: 40 },
        state,
    });

    it('⛔ shows Public refused - aria-disabled, never natively disabled - with the reason as its description', () => {
        render(
            <Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={privateOnly()} publicRefusal="policy.book" />,
        );

        const pub = radio(v.public);

        expect(pub.getAttribute('aria-disabled')).toBe('true');
        expect(pub.disabled).toBe(false);
        expect(descriptionOf(pub)).toBe(REASON);
        expect(screen.getByText(REASON)).toBeTruthy();
    });

    it('⛔ keeps the refused Public focusable: programmatically, from a click, and by arrowing onto it', async () => {
        const user = userEvent.setup();
        render(
            <Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={privateOnly()} publicRefusal="policy.book" />,
        );

        radio(v.public).focus();
        expect(document.activeElement).toBe(radio(v.public));

        radio(v.private).focus();
        await user.keyboard('{ArrowUp}');
        expect(document.activeElement).toBe(radio(v.public));

        await user.click(radio(v.private));
        await user.click(radio(v.public));
        expect(document.activeElement).toBe(radio(v.public));
    });

    it('⛔ choosing the refused Public changes nothing, by click or by arrow, and the recipe stays Private', async () => {
        const user = userEvent.setup();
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

        await user.click(radio(v.public));
        radio(v.private).focus();
        await user.keyboard('{ArrowUp}');

        expect(onChange).not.toHaveBeenCalled();
        expect(onConfirmPublic).not.toHaveBeenCalled();
        expect(radio(v.private).checked).toBe(true);
    });

    it('says the same with paid features hidden: the reason is about the source, not the plan', () => {
        render(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="hidden"
                facts={privateOnly('hidden')}
                publicRefusal="policy.book"
            />,
        );

        expect(descriptionOf(radio(v.public))).toBe(REASON);
    });

    it('⛔ Public is NOT refused for a recipe the cook wrote, or for an imported public-web recipe', () => {
        const { rerender } = render(
            <Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" facts={{ ...privateOnly(), rule: 'slots' }} />,
        );

        expect(radio(v.public).getAttribute('aria-disabled')).toBeNull();
        expect(screen.queryByText(REASON)).toBeNull();

        rerender(
            <Harness
                initial={PRIVATE_DRAFT}
                paidFeatures="granted"
                facts={{ ...privateOnly('granted'), rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null) }}
            />,
        );

        expect(radio(v.public).getAttribute('aria-disabled')).toBeNull();
        expect(screen.queryByText(REASON)).toBeNull();
    });
});

describe('RecipeVisibilityField (web) - over the limit after a downgrade', () => {
    const OVER = { kind: 'full', used: 60, limit: 50 } as const;
    const AT = { kind: 'full', used: 50, limit: 50 } as const;
    const SENTENCE =
        'You have 60 private recipes and 50 private slots. They stay private. To make another recipe private, first bring your private recipes under 50.';
    const slots = (standing: RecipePrivateFacts['standing'], state: PaidFeatureState): RecipePrivateFacts => ({
        rule: 'slots',
        standing,
        state,
    });

    it('says what the cook holds, that it stays private, and what to do - from the server`s numbers', () => {
        render(<Harness paidFeatures="upsell" facts={slots(OVER, 'upsell')} />);

        expect(screen.getByText(SENTENCE)).toBeTruthy();
    });

    it('⛔ offers About Pro where paid features are shown, and it opens the upsell', async () => {
        const user = userEvent.setup();
        const onPremiumRequired = vi.fn();
        render(<Harness paidFeatures="upsell" facts={slots(OVER, 'upsell')} onPremiumRequired={onPremiumRequired} />);

        await user.click(screen.getByRole('button', { name: 'About Pro' }));

        expect(onPremiumRequired).toHaveBeenCalledOnce();
    });

    it.each(['hidden', 'loading'] as const)('⛔ offers no Pro link when paid features are %s', (state) => {
        render(<Harness paidFeatures={state} facts={slots(OVER, state)} />);

        expect(screen.getByText(SENTENCE)).toBeTruthy();
        expect(screen.queryByRole('button', { name: /Pro/u })).toBeNull();
    });

    it('is not said at exactly the limit: that is "all in use", not "over"', () => {
        render(<Harness paidFeatures="upsell" facts={slots(AT, 'upsell')} />);

        expect(screen.queryByText(/They stay private/u)).toBeNull();
        expect(screen.queryByRole('button', { name: 'About Pro' })).toBeNull();
    });

    it('is not said for a recipe that already holds its slot', () => {
        render(
            <Harness
                initial={{ ...defaultRecipeFormValues(), visibility: 'private' }}
                paidFeatures="upsell"
                facts={slots(OVER, 'upsell')}
            />,
        );

        expect(screen.queryByText(/They stay private/u)).toBeNull();
    });
});

/**
 * ADR-0095: the passive line under the Public card, and the held note. The line is drawn only when the host gives it (the
 * host gives it exactly when no sheet will ask), and a held recipe refuses Public with its own note and no line.
 */
describe('RecipeVisibilityField (web) - the passive line and the held note (ADR-0095)', () => {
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

    it('draws the line when the host gives it and the Public radio is described by it', () => {
        render(fieldWith({ confirmLine: LINE }));

        expect(screen.getByText(LINE)).toBeTruthy();
        const describedBy = radio('Public').getAttribute('aria-describedby') ?? '';
        expect(describedBy.split(' ').map((id) => document.getElementById(id)?.textContent)).toContain(LINE);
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
 * source, focus goes to the group so the note is read next.
 */
describe('RecipeVisibilityField (web) - an unavailable Public card and the focus signal', () => {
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

    const cardOf = (title: string): HTMLElement => {
        const card = screen.getByText(title).closest('label');

        if (card === null) {
            throw new Error(`No card is titled ${title}.`);
        }

        return card;
    };

    it('⛔ draws the held Public as unavailable: a muted border, a muted title, no opacity, the note at the secondary colour', () => {
        render(fieldWith({ publicRefusal: 'sourceConflict' }));

        expect(cardOf(v.public).className).toContain('border-line-divider');
        expect(cardOf(v.public).className).not.toContain('border-line-control');
        expect(cardOf(v.public).className).toContain('cursor-not-allowed');
        // The opaque muted role, never an alpha: an alpha-tinted text colour passes as a token and fails as a pixel.
        expect(screen.getByText(v.public).classList.contains('text-ink-muted')).toBe(true);
        expect(screen.getByText(v.public).classList.contains('text-ink')).toBe(false);
        expect(cardOf(v.public).innerHTML).not.toMatch(/opacity/u);
        expect(radio(v.public).getAttribute('aria-disabled')).toBe('true');
        // The reason is the one thing on the card that must stay readable.
        expect(screen.getByText(recipeActionMessages.en.publicRefusal.sourceConflict).className).toContain(
            'text-ink-muted',
        );
    });

    it('draws a Public that can be chosen, and the Private card beside it, at full strength', () => {
        render(fieldWith({}));

        expect(cardOf(v.public).className).toContain('border-line-control');
        expect(screen.getByText(v.public).classList.contains('text-ink')).toBe(true);
        expect(screen.getByText(v.private).classList.contains('text-ink')).toBe(true);
        expect(radio(v.public).getAttribute('aria-disabled')).toBeNull();
    });

    it('moves focus to the "Who can see it" group when the signal advances and focus was lost', () => {
        const { rerender } = render(fieldWith({ focusSignal: 0 }));

        expect(document.activeElement).toBe(document.body);

        rerender(fieldWith({ focusSignal: 1 }));

        expect(document.activeElement).toBe(screen.getByRole('group', { name: v.legend }));
    });

    it('does not take focus from where the cook put it', () => {
        const { rerender } = render(fieldWith({ focusSignal: 0 }));
        radio(v.private).focus();

        rerender(fieldWith({ focusSignal: 1 }));

        expect(document.activeElement).toBe(radio(v.private));
    });

    it('moves no focus on first render, whatever the signal holds', () => {
        render(fieldWith({ focusSignal: 3 }));

        expect(document.activeElement).toBe(document.body);
    });
});

/**
 * Board P6 (plan makePublicRefusalNotice U3, KTD-5; designer DF-3 and "Redteam fixes"): the editor's Public card says the SAME
 * reason line the recipe page says, for every reason, including "From another person", whose rule is slots. The card is
 * described by the reason alone, is never in a live region, and pressing it changes nothing.
 */
describe('RecipeVisibilityField (web) - the reason on the refused Public card (P6)', () => {
    const CONFIRM = 'By making this public, you confirm it is your own recipe.';
    const lines = recipeActionMessages.en.publicRefusal;
    const PRIVATE_DRAFT = { ...defaultRecipeFormValues(), visibility: 'private' } as const;

    it.each([
        ['fromPerson', lines.fromPerson],
        ['unrecognised', lines.unrecognised],
        ['policy.webPage', lines.policyWebPage],
        ['policy.book', lines.policyBook],
        ['policy.paidSite', lines.policyPaidSite],
        ['sourceConflict', lines.sourceConflict],
    ] as const)(
        '%s: Public is refused, described by that line alone, and the line is not a live region',
        (reason, line) => {
            render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal={reason} />);

            expect(radio(v.public).getAttribute('aria-disabled')).toBe('true');
            expect(descriptionOf(radio(v.public))).toBe(line);
            expect(screen.getByText(line).closest('[role="alert"], [role="status"], [aria-live]')).toBeNull();
        },
    );

    // Designer, 2026-11-17: the reason read as part of "Anyone can find it in Discover". The lock parts the two, and the
    // hint, which is not true of a card that cannot be chosen, goes.
    it('⛔ a refused card draws the lock before its reason, hidden from a screen reader, and no hint', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal="policy.webPage" />);

        const card = radio(v.public).closest('label');
        const lock = card?.querySelector('svg');

        expect(lock?.closest('[aria-hidden="true"]')).toBeTruthy();
        expect(lock?.compareDocumentPosition(screen.getByText(lines.policyWebPage))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(screen.queryByText(v.publicHint)).toBeNull();
    });

    it('⛔ a card that can be chosen draws its hint and no lock', () => {
        render(<Harness initial={PRIVATE_DRAFT} paidFeatures="upsell" publicRefusal="policy.webPage" />);

        expect(radio(v.private).closest('label')?.querySelector('svg')).toBeNull();
        expect(descriptionOf(radio(v.private))).toContain(v.privateHint);
    });

    it('⛔ both cards refused: Public says the reason, Private says its slots note and offers the ways forward', () => {
        const facts: RecipePrivateFacts = {
            rule: 'privateOnly',
            standing: { kind: 'full', used: 50, limit: 50 },
            state: 'upsell',
        };
        render(<Harness paidFeatures="upsell" facts={facts} publicRefusal="policy.webPage" confirmLine={CONFIRM} />);

        expect(descriptionOf(radio(v.public))).toBe(lines.policyWebPage);
        expect(screen.getByText('Not available. All 50 of your private slots are in use.')).toBeTruthy();
        expect(screen.getByText(v.wayMakePublic)).toBeTruthy();
        expect(screen.getByText(v.wayDelete)).toBeTruthy();
        // The host gives a passive line; with Public refused it is never drawn.
        expect(screen.queryByText(CONFIRM)).toBeNull();
    });

    it('⛔ a "From another person" recipe (rule slots) refuses Public, and pressing it changes nothing and asks no confirm', async () => {
        const user = userEvent.setup();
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

        await user.click(radio(v.public));

        expect(onChange).not.toHaveBeenCalled();
        expect(onConfirmPublic).not.toHaveBeenCalled();
        expect(radio(v.private).checked).toBe(true);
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

            expect(descriptionOf(radio(v.public))).toBe(
                reason === 'fromPerson' ? lines.fromPerson : lines.policyWebPage,
            );
            expect(radio(v.private).checked).toBe(true);
            expect(descriptionOf(radio(v.private))).toContain(
                'Not available. All 50 of your private slots are in use.',
            );
            expect(screen.getByText(v.wayMakePublic)).toBeTruthy();
            expect(screen.getByText(v.wayDelete)).toBeTruthy();
        },
    );
});
