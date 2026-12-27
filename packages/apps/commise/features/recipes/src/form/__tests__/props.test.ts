/**
 * Unit tests for the recipe draft's pure helpers (FR-001b): the `setDifficulty` transition — now a member of
 * `DraftAction`, applied through {@link applyDraftAction}, the single entry point both platform leaves share
 * — and {@link difficultyOptions} (the ordered, localized option set). Kept mutation-strong: clearing must
 * REMOVE the key (so the update mapper can distinguish "not stated" from a stated value), never store an
 * explicit `undefined`.
 */
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { PaidFeatureState } from '@commise/features-account';

import {
    classifyUnit,
    CUISINES,
    normalizeUnit,
    RECIPE_MEAL_TYPES,
    RecipeDifficulty,
    RecipeSourceType,
    RecipeVisibility,
} from '@kitchensink/recipe-core';

import { privateRuleForDraft, type RecipePrivateFacts } from '../../actions/recipePrivateGate.js';
import { recipeActionMessages } from '../../actions/messages.js';
import { editorMessages } from '../../editor/messages.js';

import { captureLineFields } from '../lineFieldsMemento.js';
import { mintedLineKey, seedLineKey } from '../lineKey.js';
import { makeRecipeFormValues, withLineKeys, withLineKey } from '../../__fixtures__/index.js';
import { recipeFormMessages, type RecipeFormMessages } from '../messages.js';
import type { RecipeFormIngredient, RecipeFormValues } from '../values.js';
import { draftQuantity } from '../quantity.js';
import type { DraftAction, ResolvedRecipeFormIngredient } from '../draftAction.js';
import type * as PropsModule from '../props.js';
import type * as PackageSurface from '../../index.js';
import {
    applyDraftAction,
    addChip,
    addChips,
    splitAtCommas,
    difficultyOptions,
    ingredientSections,
    mealTypeOptions,
    quantityInputValue,
    removeChipAt,
    cuisineSuggestions,
    unitClassNote,
    unresolvedLineNote,
    visibilityChoice,
    visibilityCardStateOf,
    visibilityFieldOf,
} from '../props.js';

const messages: Pick<
    RecipeFormMessages,
    'difficultyEasy' | 'difficultyMedium' | 'difficultyHard' | 'difficultyNotStated'
> = {
    difficultyEasy: 'Easy',
    difficultyMedium: 'Medium',
    difficultyHard: 'Hard',
    difficultyNotStated: 'Not stated',
};

describe('setDifficulty', () => {
    it('states a difficulty when given a value', () => {
        const next = applyDraftAction(makeRecipeFormValues(), {
            kind: 'setDifficulty',
            value: RecipeDifficulty.HARD,
        });

        expect(next.difficulty).toBe('hard');
    });

    it('overwrites a previously-stated difficulty', () => {
        const next = applyDraftAction(makeRecipeFormValues({ difficulty: RecipeDifficulty.EASY }), {
            kind: 'setDifficulty',
            value: RecipeDifficulty.MEDIUM,
        });

        expect(next.difficulty).toBe('medium');
    });

    it('REMOVES the difficulty key when cleared (not stored as undefined)', () => {
        // Mutation guard: an implementation that set `difficulty: undefined` would keep the key present, and
        // the update mapper (which branches on `values.difficulty === undefined`) would still clear correctly
        // — but the omit-never-undefined convention forbids it (§6; NOT compiler-enforced) and the intent is a
        // genuine absence. Pin the absence.
        const next = applyDraftAction(makeRecipeFormValues({ difficulty: RecipeDifficulty.HARD }), {
            kind: 'setDifficulty',
            value: undefined,
        });

        expect(next.difficulty).toBeUndefined();
        expect('difficulty' in next).toBe(false);
    });

    it('does not mutate the input values', () => {
        const values = makeRecipeFormValues({ difficulty: RecipeDifficulty.HARD });

        applyDraftAction(values, { kind: 'setDifficulty', value: undefined });

        expect(values.difficulty).toBe('hard');
    });
});

describe('difficultyOptions', () => {
    it('lists Easy, Medium, Hard, then a not-stated (clear) option in order', () => {
        const options = difficultyOptions(messages as RecipeFormMessages);

        expect(options.map((option) => option.label)).toEqual(['Easy', 'Medium', 'Hard', 'Not stated']);
        expect(options.map((option) => option.value)).toEqual([
            RecipeDifficulty.EASY,
            RecipeDifficulty.MEDIUM,
            RecipeDifficulty.HARD,
            undefined,
        ]);
    });

    it('marks ONLY the last option as the clear option (no value)', () => {
        const options = difficultyOptions(messages as RecipeFormMessages);

        expect(options.filter((option) => option.value === undefined)).toHaveLength(1);
        expect(options[options.length - 1]?.value).toBeUndefined();
    });
});

describe('addChip (U6 tag/dietary chip control)', () => {
    it('appends a trimmed token to the list', () => {
        expect(addChip(['quick'], '  easy  ')).toEqual(['quick', 'easy']);
    });

    it('drops a blank / whitespace-only token (a copy, no add)', () => {
        expect(addChip(['quick'], '   ')).toEqual(['quick']);
        expect(addChip(['quick'], '')).toEqual(['quick']);
    });

    it('drops a case-insensitive duplicate rather than adding it', () => {
        expect(addChip(['Quick', 'dinner'], 'quick')).toEqual(['Quick', 'dinner']);
    });

    it('keeps a comma inside the token verbatim (never splits — it is not a separator)', () => {
        // Mutation guard: a comma-splitting implementation would yield two chips; the chip control treats the
        // whole entry as one token.
        expect(addChip([], 'salt, pepper')).toEqual(['salt, pepper']);
    });

    it('does not mutate the input list', () => {
        const list = ['quick'];
        addChip(list, 'easy');
        expect(list).toEqual(['quick']);
    });

    it('returns a NEW array even when nothing is added (so length comparison is safe, ref differs)', () => {
        const list = ['quick'];
        const result = addChip(list, 'quick');
        expect(result).not.toBe(list);
        expect(result).toEqual(['quick']);
    });
});

describe('removeChipAt (U6 tag/dietary chip control)', () => {
    it('removes the chip at the given index', () => {
        expect(removeChipAt(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    });

    it('is a no-op copy for an out-of-range index', () => {
        expect(removeChipAt(['a', 'b'], 5)).toEqual(['a', 'b']);
    });

    it('does not mutate the input list', () => {
        const list = ['a', 'b'];
        removeChipAt(list, 0);
        expect(list).toEqual(['a', 'b']);
    });
});

describe('quantityInputValue (U9 — what a quantity field DISPLAYS)', () => {
    it('shows a stated amount', () => {
        expect(quantityInputValue(2, 'en-US')).toBe('2');
    });

    it('shows an absent bound as an EMPTY field, not a zero and not "NaN" (R40)', () => {
        expect(quantityInputValue(undefined, 'en-US')).toBe('');
    });

    it('shows an amount with no group mark and the region’s decimal mark, so a backspace never shrinks it', () => {
        expect(quantityInputValue(1500, 'en-US')).toBe('1500');
        expect(quantityInputValue(1500, 'en-DE')).toBe('1500');
        expect(quantityInputValue(1234.5, 'en-DE')).toBe('1234,5');
        expect(quantityInputValue(Number.NaN, 'en-US')).toBe('');
    });

    it('shows a zero the user actually typed', () => {
        expect(quantityInputValue(0, 'en-US')).toBe('0');
    });
});

describe('setIngredientQuantityLow (U9)', () => {
    const values = makeRecipeFormValues();

    /** The action this suite drives, with its bound as the only varying part. */
    const low = (value?: number): DraftAction => ({ kind: 'setIngredientQuantityLow', index: 0, value });

    it('states the lower bound', () => {
        expect(applyDraftAction(values, low(3)).ingredients[0]?.quantity).toBe(3);
    });

    it('clears the lower bound to the draft`s absent sentinel', () => {
        expect(applyDraftAction(values, low(undefined)).ingredients[0]?.quantity).toBeNaN();
    });

    it('leaves other fields on the line untouched', () => {
        const next = applyDraftAction(values, low(3));

        expect(next.ingredients[0]?.unit).toBe('tbsp');
        expect(next.title).toBe(values.title);
    });
});

describe('setIngredientQuantityHigh (U9)', () => {
    const values = makeRecipeFormValues();

    /** The action this suite drives, at a chosen index, with its bound as the only varying part. */
    const high = (index: number, value?: number): DraftAction => ({
        kind: 'setIngredientQuantityHigh',
        index,
        value,
    });

    it('states the upper bound', () => {
        expect(applyDraftAction(values, high(0, 3)).ingredients[0]?.quantityHigh).toBe(3);
    });

    it('REMOVES the key when the upper bound is cleared (never an explicit undefined)', () => {
        // Mirrors `setDifficulty`: the omit-never-undefined convention forbids storing `undefined` (§6), and an absent
        // key is what `statedQuantity` reads as "one value, not a range".
        const stated = applyDraftAction(values, high(0, 3));
        const cleared = applyDraftAction(stated, high(0, undefined));

        expect('quantityHigh' in (cleared.ingredients[0] ?? {})).toBe(false);
    });

    /**
     * ⛔ THE MUTANT THIS EXISTS TO KILL, and it is the one the collapse onto a single entry point actually
     * shipped: routing this action through the `updateIngredientAt` patch path. A `Partial` patch can only
     * ADD or overwrite a key, never delete one, so clearing wrote `quantityHigh: NaN` and left the key
     * PRESENT — which `draftQuantity` hands to `statedQuantity`, which reads a non-finite upper bound as no
     * amount at all. The assertion above ('quantityHigh' in …) is the structural half; this is the half that
     * says why anyone should care, because the key-presence check alone reads like a style preference.
     *
     * ⚠️ `draftQuantityVerdict` does NOT catch it — it filters the non-finite bound out before judging, so
     * it still reports `stated` while the wire body carries `{ kind: 'absent' }`. A row that looks complete
     * and is silently discarded is precisely what R40/R42 exist to prevent.
     */
    it('⛔ a cleared upper bound leaves the LOWER bound stated — never collapses the pair to absent', () => {
        const stated = applyDraftAction(values, high(0, 3));
        const cleared = applyDraftAction(stated, high(0, undefined));

        expect(draftQuantity(cleared.ingredients[0] as RecipeFormIngredient)).toEqual({ kind: 'exact', value: 2 });
    });

    it('does not touch the lower bound', () => {
        expect(applyDraftAction(values, high(0, 3)).ingredients[0]?.quantity).toBe(2);
    });

    it('patches only the addressed line', () => {
        const twoLines = makeRecipeFormValues({
            ingredients: withLineKeys([
                { isUserEntered: false, ingredientId: 'a', name: 'Flour', quantity: 2 },
                { isUserEntered: false, ingredientId: 'b', name: 'Water', quantity: 1 },
            ]),
        });

        const next = applyDraftAction(twoLines, high(1, 2));

        expect(next.ingredients[0]?.quantityHigh).toBeUndefined();
        expect(next.ingredients[1]?.quantityHigh).toBe(2);
    });
});

/**
 * U27 — THE SECTION FOLD, and the two ways it can be written wrong.
 *
 * `ingredientSections` is the ONE projection both form leaves render from, so a platform cannot fold
 * differently from the other. It is pure and total, and the cases below are written against the two
 * mistakes that produce a plausible-looking but wrong list:
 *
 *  1. **Grouping by LABEL IDENTITY instead of by consecutive run.** `[Dry][Wet][Dry]` would collapse to two
 *     sections and pull the third line up beside the first — REORDERING the recipe. A stored order must
 *     never move.
 *  2. **Emitting section chrome for an ungrouped recipe.** Most recipes will never group, and those must not
 *     look unfinished — an ungrouped list is ONE unlabelled section and the leaves render no heading for it.
 */
describe('U27 — ingredientSections (the consecutive-run fold)', () => {
    /** Form values carrying the given per-line group labels, in order. */
    const withGroups = (labels: readonly (string | undefined)[]): RecipeFormValues => ({
        ...makeRecipeFormValues(),
        ingredients: labels.map((groupLabel, i) => ({
            key: seedLineKey(1, i),
            isUserEntered: false,
            ingredientId: `ing-${i}`,
            name: `Food ${i}`,
            quantity: 1,
            ...(groupLabel === undefined ? {} : { groupLabel }),
        })),
    });

    it('an UNGROUPED recipe is ONE unlabelled section — no chrome, and the flat list is unchanged', () => {
        const sections = ingredientSections(withGroups([undefined, undefined, undefined]));

        expect(sections).toHaveLength(1);
        expect(sections[0]?.label).toBeUndefined();
        expect(sections[0]?.lines.map((entry) => entry.index)).toEqual([0, 1, 2]);
    });

    it('an EMPTY recipe folds to no sections at all', () => {
        expect(ingredientSections(withGroups([]))).toEqual([]);
    });

    it('splits into one section per label, in stored order', () => {
        const sections = ingredientSections(withGroups(['Dry', 'Dry', 'Wet']));

        expect(sections.map((section) => section.label)).toEqual(['Dry', 'Wet']);
        expect(sections[0]?.lines.map((entry) => entry.index)).toEqual([0, 1]);
        expect(sections[1]?.lines.map((entry) => entry.index)).toEqual([2]);
    });

    // ⛔ MISTAKE 1. Folding by label identity gives `[Dry(0,2)][Wet(1)]` — two sections, and line 2 rendered
    // above line 1. The recipe's own order would have silently changed.
    it('⛔ a label repeated NON-ADJACENTLY is TWO sections, in stored order — never merged', () => {
        const sections = ingredientSections(withGroups(['Dry', 'Wet', 'Dry']));

        expect(sections.map((section) => section.label)).toEqual(['Dry', 'Wet', 'Dry']);
        expect(sections.flatMap((section) => section.lines.map((entry) => entry.index))).toEqual([0, 1, 2]);
    });

    it('a MIXED recipe leads with the ungrouped run as an unlabelled section', () => {
        const sections = ingredientSections(withGroups([undefined, 'For the sauce', 'For the sauce']));

        expect(sections.map((section) => section.label)).toEqual([undefined, 'For the sauce']);
        expect(sections[0]?.lines.map((entry) => entry.index)).toEqual([0]);
        expect(sections[1]?.lines.map((entry) => entry.index)).toEqual([1, 2]);
    });

    it('an ungrouped run AFTER a section is its own unlabelled section, not folded back into the first', () => {
        const sections = ingredientSections(withGroups(['Dry', undefined]));

        expect(sections.map((section) => section.label)).toEqual(['Dry', undefined]);
    });

    // The fold is a PROJECTION: every line appears exactly once, and each entry's `index` addresses the same
    // line in `values.ingredients` — which is what every edit helper takes. An index that drifted would edit
    // the wrong row while looking perfectly correct on screen.
    it('is a lossless projection — every line appears once, and its index still addresses it', () => {
        const values = withGroups(['Dry', 'Wet', 'Dry', undefined]);
        const sections = ingredientSections(values);
        const entries = sections.flatMap((section) => section.lines);

        expect(entries).toHaveLength(values.ingredients.length);

        for (const entry of entries) {
            expect(values.ingredients[entry.index]).toBe(entry.line);
        }
    });
});

/**
 * U28 (was U27) — the ONE append transition, and a new line joins the section the cook is currently
 * building.
 *
 * ⚠️ REWRITTEN FROM `addIngredient`, which U28 DELETED. The old transition appended a BLANK, UNRESOLVED
 * line — the dead end this unit removes: `validateRecipeForm` refused it and `toCreateRecipeInput` dropped
 * it. `appendResolvedIngredient` takes a line the picker already resolved, so the section-inheritance rule
 * U27 established now sits on the path a cook actually walks (it used to sit ONLY on the dead one, which
 * meant the working picker path silently lost sectioning).
 *
 * ⛔ Its parameter is {@link ResolvedRecipeFormIngredient} — `ingredientId` narrowed to `string`. That is
 * the type-level half of "no path can create an unresolved row": the only remaining append transition
 * cannot EXPRESS one.
 *
 * ⚠️ The brief is explicit that "per-row typing is the wrong primary interaction" — a cook would type
 * "For the marinade" eight times. It appends at the END, so inheriting the LAST line's label is exactly
 * what building a section top-down means: name it once on the first row, then keep adding. Starting a new
 * section is still one edit (type a different label), and an ungrouped list stays ungrouped because there
 * is nothing to inherit.
 */
describe('U28 — appendResolvedIngredient inherits the section being built', () => {
    const lineWith = (
        over: Omit<Partial<ResolvedRecipeFormIngredient>, 'ingredientId'>,
    ): ResolvedRecipeFormIngredient => ({
        isUserEntered: false,
        name: 'Onion',
        quantity: 1,
        ...over,
        ingredientId: 'ing-1',
    });

    const picked = (
        over: Omit<Partial<ResolvedRecipeFormIngredient>, 'ingredientId'> = {},
    ): ResolvedRecipeFormIngredient => ({
        isUserEntered: false,
        name: 'Garlic',
        quantity: 1,
        ...over,
        ingredientId: 'ing-picked',
    });

    /** The append action, so each case below varies only the draft it is applied to. The edge mints the key. */
    const append = (line: ResolvedRecipeFormIngredient, key = mintedLineKey('picked')): DraftAction => ({
        kind: 'appendResolvedIngredient',
        key,
        line,
    });

    /**
     * REWRITTEN after the staff-architect REVIEW (F1): the reducer used to mint the key itself, one past the highest in
     * the draft, which reissues a key once that line is removed. The key now arrives on the action, minted at the edge
     * from a source that never repeats, so the transition stays pure.
     */
    it('gives the appended line the key the action carries (plan 002 V1: rows are keyed, never indexed)', () => {
        const start = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [] },
            append(picked(), mintedLineKey('one')),
        );
        const next = applyDraftAction(start, append(picked({ name: 'Leek' }), mintedLineKey('two')));

        expect(next.ingredients.map((line) => line.key)).toEqual([mintedLineKey('one'), mintedLineKey('two')]);
    });

    it('⛔ a key on the LINE cannot override the action\u2019s (the line type has none, and the spread puts the key last)', () => {
        const smuggled = { ...picked(), key: mintedLineKey('smuggled') };
        const next = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [] },
            append(smuggled, mintedLineKey('real')),
        );

        expect(next.ingredients[0]?.key).toBe(mintedLineKey('real'));
    });

    it('keeps every existing line\u2019s key when appending', () => {
        const start = applyDraftAction(makeRecipeFormValues(), append(picked()));
        const next = applyDraftAction(start, append(picked({ name: 'Leek' })));

        expect(next.ingredients[0]?.key).toBe(start.ingredients[0]?.key);
    });

    it('appends into the LAST line’s section', () => {
        const next = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [withLineKey(lineWith({ groupLabel: 'For the marinade' }))] },
            append(picked()),
        );

        expect(next.ingredients[1]?.groupLabel).toBe('For the marinade');
    });

    it('appends UNGROUPED when the last line is ungrouped — nothing to inherit', () => {
        const next = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [withLineKey(lineWith({}))] },
            append(picked()),
        );

        expect(next.ingredients[1]).not.toHaveProperty('groupLabel');
    });

    it('appends UNGROUPED into an empty list', () => {
        const next = applyDraftAction({ ...makeRecipeFormValues(), ingredients: [] }, append(picked()));

        expect(next.ingredients[0]).not.toHaveProperty('groupLabel');
    });

    // ⛔ Only the SECTION is inherited. Inheriting the preparation would assert "finely chopped" about a
    // food the picker resolved without any such claim.
    it('⛔ inherits ONLY the section — never the preparation, the food, or the quantity', () => {
        const next = applyDraftAction(
            {
                ...makeRecipeFormValues(),
                ingredients: [withLineKey(lineWith({ groupLabel: 'Dry', preparation: 'sifted', name: 'Flour' }))],
            },
            append(picked({ name: 'Garlic', quantity: 3 })),
        );

        expect(next.ingredients[1]).not.toHaveProperty('preparation');
        expect(next.ingredients[1]?.name).toBe('Garlic');
        expect(next.ingredients[1]?.quantity).toBe(3);
        expect(next.ingredients[1]?.ingredientId).toBe('ing-picked');
    });

    // The trim/blank rule `sectionLabelOf` owns: a cleared or padded label is never propagated, so the next
    // line does not acquire a section of `'  '` that renders as an EMPTY heading.
    it('never inherits a BLANK or padded section label', () => {
        const blank = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [withLineKey(lineWith({ groupLabel: '   ' }))] },
            append(picked()),
        );
        const padded = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [withLineKey(lineWith({ groupLabel: ' Dry ' }))] },
            append(picked()),
        );

        expect(blank.ingredients[1]).not.toHaveProperty('groupLabel');
        expect(padded.ingredients[1]?.groupLabel).toBe('Dry');
    });

    it('is pure — the input values and their lines are untouched', () => {
        const values = { ...makeRecipeFormValues(), ingredients: [withLineKey(lineWith({ groupLabel: 'Dry' }))] };
        const before = structuredClone(values);

        applyDraftAction(values, append(picked()));

        expect(values).toEqual(before);
    });

    /**
     * ⛔ THE MUTANT THIS EXISTS TO KILL: "restore the append-an-empty-row behaviour". `addIngredient` and
     * `blankIngredient` were the ONLY production constructors of an unresolved line; both are gone, and a
     * re-export of either would resurrect the dead end wholesale. Asserted against the PACKAGE's public
     * surface, not the module's, because the leaves import from `./props.js` while apps import from
     * `@commise/features-recipes` — a partial deletion that left an aggregate surface intact would still
     * ship it.
     *
     * ⚠️ There is no `form/index.js` barrel (`CODING_STANDARDS §4`: a barrel is permitted only as a package
     * export), so the package barrel below is the only aggregate surface these symbols could reach, and
     * `props.js` is the only module that could declare them.
     */
    it('⛔ neither addIngredient nor blankIngredient is exported any more', () => {
        // ⛔ REWRITTEN as a COMPILE-TIME assertion over type-only namespace imports. A runtime `await import()`
        // of the package barrel pulls the whole package graph (`@commise/ui` included) into the worker (~2.8s
        // under a full `turbo run test`, flaking without a 30s budget) for a question the type system answers
        // exactly: a value re-exported from either surface is a member of that module's namespace type. `tsc`
        // (this package's `typecheck`, which includes `src/**`) fails the build if either symbol reappears on
        // either surface.
        expectTypeOf<typeof PropsModule>().not.toHaveProperty('addIngredient');
        expectTypeOf<typeof PropsModule>().not.toHaveProperty('blankIngredient');
        expectTypeOf<typeof PackageSurface>().not.toHaveProperty('addIngredient');
        expectTypeOf<typeof PackageSurface>().not.toHaveProperty('blankIngredient');
    });
});

/**
 * U27 — moving a line between sections is a SINGLE-FIELD update, which is the whole reason the wire models a
 * per-line label rather than a `(group, lines[])` structure: a structure needs a splice across two
 * positions, and a splice is where a line's other fields get dropped.
 */
describe('U27 — moving a line between sections preserves everything else', () => {
    it('changes only the group label', () => {
        const line: RecipeFormIngredient = withLineKey({
            isUserEntered: false,
            ingredientId: 'ing-1',
            name: 'Onion',
            quantity: 2,
            quantityHigh: 3,
            unit: 'cup',
            displayText: 'a note',
            preparation: 'finely chopped',
            groupLabel: 'For the marinade',
            userCalories: 40,
        });
        const moved = applyDraftAction(
            { ...makeRecipeFormValues(), ingredients: [line] },
            { kind: 'updateIngredientAt', index: 0, patch: { groupLabel: 'For the topping' } },
        );

        expect(moved.ingredients[0]).toEqual({ ...line, groupLabel: 'For the topping' });
    });
});

/**
 * U28 — the note an UNRESOLVED row wears, and the reason a cook can act on.
 *
 * DESIGN PATTERN: the same Specification-to-copy adapter `unitClassNote` and `resolutionStatusLabel` are —
 * ONE mapping from a domain verdict to a localized string, shared by both platform leaves so they cannot
 * say different things about the same row.
 *
 * ⛔ ITS VERDICT COMES FROM `values`, NEVER FROM `errors`. Until U28 an unresolved row was marked only after
 * a submit attempt populated `errors.ingredients`, so a draft restored holding one rendered as an ordinary,
 * complete-looking row — and `toCreateRecipeInput` then dropped it in silence on save. The ingredient-entry
 * brief rules that out in as many words: "Do not design a row that looks complete but is silently
 * discarded." The note is what makes the row honest without hiding it.
 *
 * ⛔ It is also the SAME predicate `validateRecipeForm` blocks on (`isResolvedIngredientId`), not a second
 * copy — a leaf marking a different set of rows from the set that blocks the wizard is the drift sharing
 * one predicate exists to prevent.
 */
describe('U28 — unresolvedLineNote', () => {
    const noteMessages = { ingredientNoFoodNote: 'No food chosen — pick one from the search above.' };
    const m = noteMessages as unknown as RecipeFormMessages;

    it('returns the note for a line with no food', () => {
        expect(
            unresolvedLineNote(m, withLineKey({ ingredientId: null, name: 'Kale', quantity: 1, isUserEntered: false })),
        ).toBe(noteMessages.ingredientNoFoodNote);
    });

    it('returns NOTHING for a resolved line — a settled row wears no warning', () => {
        expect(
            unresolvedLineNote(
                m,
                withLineKey({ ingredientId: 'ing-1', name: 'Kale', quantity: 1, isUserEntered: false }),
            ),
        ).toBeUndefined();
    });

    it('treats an EMPTY-STRING id as unresolved, exactly as the validator does', () => {
        // Mutation guard: a bare `!== null` check would pass a `''` id here while `validateRecipeForm`'s own
        // `isResolvedIngredientId` refused it — the leaf would show a clean row the wizard will not pass.
        expect(
            unresolvedLineNote(m, withLineKey({ ingredientId: '', name: 'Kale', quantity: 1, isUserEntered: false })),
        ).toBe(noteMessages.ingredientNoFoodNote);
    });

    it('does not depend on anything else the line holds', () => {
        // A row can be unresolved AND fully filled in — that is exactly the state that looked complete.
        const filled = {
            ingredientId: null,
            name: 'Kale',
            quantity: 2,
            unit: 'cups',
            preparation: 'chopped',
            isUserEntered: false,
        };

        expect(unresolvedLineNote(m, withLineKey(filled))).toBe(noteMessages.ingredientNoFoodNote);
    });
});

/**
 * U28 — the COMPILE-TIME half of "no path can create an unresolved row".
 *
 * ⛔ A runtime test cannot prove this and a source grep cannot either (a grep sees through no variable). The
 * guarantee is that the form's ONE append transition takes a line whose `ingredientId` is a `string`, so an
 * unresolved line is not a value that can be passed — the failure is a BUILD failure, before any test runs.
 */
describe('U28 — the append transition cannot express an unresolved line', () => {
    /**
     * The append action's `line`, reached through the PUBLIC surface.
     *
     * ⛔ Narrowed out of {@link DraftAction} rather than read off the private function's `Parameters`, and
     * that is the point rather than a mechanical consequence of the collapse: the guarantee has to hold at
     * the door every caller actually goes through. `Parameters<typeof applyDraftAction>[1]` is the WHOLE
     * union and would assert nothing about this member.
     */
    type AppendedLine = Extract<DraftAction, { kind: 'appendResolvedIngredient' }>['line'];

    it('takes a line whose ingredientId is a plain string, not `string | null`', () => {
        expectTypeOf<AppendedLine>().toHaveProperty('ingredientId').toEqualTypeOf<string>();
    });

    it('⛔ a bare RecipeFormIngredient is NOT assignable to it', () => {
        expectTypeOf<RecipeFormIngredient>().not.toExtend<AppendedLine>();
    });

    /**
     * REWRITTEN for plan 002 V1. This used to assert that a resolved line IS a `RecipeFormIngredient`. It no longer
     * is, on purpose: a line's identity (`key`) is minted by the reducer, so the append input is a draft line minus
     * its key, and a caller cannot choose (or collide with) another line's identity.
     */
    it('a resolved line is a RecipeFormIngredient minus its key (the reducer mints identity)', () => {
        expectTypeOf<ResolvedRecipeFormIngredient>().toExtend<Omit<RecipeFormIngredient, 'key'>>();
        expectTypeOf<ResolvedRecipeFormIngredient>().not.toHaveProperty('key');
    });
});

describe('setMealType / mealTypeOptions (U34 — the closed axis, cleared by KEY REMOVAL)', () => {
    it('states a meal type', () => {
        expect(applyDraftAction(makeRecipeFormValues(), { kind: 'setMealType', value: 'dinner' }).mealType).toBe(
            'dinner',
        );
    });

    it('REMOVES the key when cleared, never stores an explicit undefined', () => {
        // Not a style point. The omit-never-undefined convention forbids the explicit `undefined` (§6), and
        // `recipeFormValuesEqual` — the discard guard — compares by `JSON.stringify`, which DROPS an
        // `undefined`-valued key. A stored `undefined` would therefore compare equal to a removed key while
        // being a different object, so the two spellings must not both exist.
        const cleared = applyDraftAction(makeRecipeFormValues({ mealType: 'dinner' }), {
            kind: 'setMealType',
            value: undefined,
        });

        expect('mealType' in cleared).toBe(false);
    });

    it('is idempotent: clearing an already-unstated draft changes nothing observable', () => {
        const values = makeRecipeFormValues();

        expect(applyDraftAction(values, { kind: 'setMealType', value: undefined })).toEqual(values);
    });

    it('touches no other field — meal type, tags and dietary flags are three separate axes', () => {
        const values = makeRecipeFormValues({ tags: ['weeknight'], dietaryFlags: ['vegan'] });
        const next = applyDraftAction(values, { kind: 'setMealType', value: 'brunch' });

        expect(next.tags).toEqual(['weeknight']);
        expect(next.dietaryFlags).toEqual(['vegan']);
    });

    it('offers every vocabulary member plus an explicit "not stated" clear, in day order', () => {
        const options = mealTypeOptions(recipeFormMessages.en);

        expect(options.map((option) => option.value)).toEqual([...RECIPE_MEAL_TYPES, undefined]);

        for (const option of options) {
            expect(option.label.length).toBeGreaterThan(0);
        }
    });

    it('gives every option a DISTINCT label, so no two chips are indistinguishable by name', () => {
        const labels = mealTypeOptions(recipeFormMessages.en).map((option) => option.label);

        expect(new Set(labels).size).toBe(labels.length);
    });
});

/**
 * U25 / U35 — the note a NON-CANONICAL unit wears, and the fold that must not stand in front of it.
 *
 * DESIGN PATTERN: Specification-to-copy adapter — ONE mapping from `recipe-core`'s `classifyUnit` verdict
 * to a localized string, shared by both platform leaves so a unit cannot be marked differently on web and
 * mobile.
 *
 * ⛔ THIS FUNCTION LOWER-CASED ITS INPUT BEFORE ASKING (U35, owner ruling 2026-08-25). That was invisible
 * while `classifyUnit` lower-cased anyway, and it became a second fold in front of a case-SENSITIVE
 * verdict the moment `T` (tablespoon) and `t` (teaspoon) stopped being the same word: the surface would
 * have judged the unit the cook did NOT type. `classifyUnit` cleans its own input, so there was never a
 * reason to fold first — which is why these cases ask about the spelling as WRITTEN.
 *
 * ⚠️ HONEST LIMIT, stated rather than dressed up. No assertion on this function's RETURN can catch the
 * removed fold on its own: `T` and `t` are both canonical, so both carry no note either way. What the
 * fold cost was that the surface's verdict was computed for a different unit than the one on screen — a
 * latent defect the moment a third case-sensitive spelling or a per-class rendering lands. The
 * `classifyUnit`/`normalizeUnit` assertions below therefore state the verdict directly, and are labelled
 * as such rather than counted as coverage of the fold.
 *
 * ⛔ What the "capital prefix" case DOES catch is the NAIVE repair — deleting the `.toLowerCase()`
 * outright. `UNIT_VOCABULARY` holds lower-case canonical forms, so the prefix test still has to fold or a
 * cook typing `C` on the way to `Cup` is told "Unrecognised unit" mid-word.
 *
 * ⚠️ This suite is also new coverage for a function that had none of its own: it was reachable only
 * through `RecipeForm.test.tsx`, which exercises the canonical and unknown branches through the DOM and
 * cannot state the case-sensitivity contract directly.
 */
describe('U25 / U35 — unitClassNote', () => {
    const noteMessages = {
        ingredientUnitSubjectiveNote: 'A measure we cannot weigh.',
        ingredientUnitUnknownNote: 'Unrecognised unit.',
    };
    const m = noteMessages as unknown as RecipeFormMessages;

    it.each(['cup', 'Cup', 'CUPS', 'Tbsp.', 'ml', 'GRAM'])('marks the canonical unit %j with nothing', (unit) => {
        expect(unitClassNote(m, unit)).toBeUndefined();
    });

    // A-011: `classifyUnit` answers `unknown` for a size word (it feeds gram conversion and must keep doing so), but the
    // add field reads a size word as a unit and the owner ruled "1 large" a fine measure. The NOTE leaves it alone.
    it.each(['large', 'Small', 'MEDIUM'])('says nothing about the size word %j', (unit) => {
        expect(classifyUnit(unit)).toBe('unknown');
        expect(unitClassNote(m, unit)).toBeUndefined();
    });

    it('still notes a word that is neither a unit nor a size word', () => {
        expect(unitClassNote(m, 'blorp')).toBe(noteMessages.ingredientUnitUnknownNote);
    });

    it.each(['T', 't', 'T.', 't.'])('marks the case-sensitive %j as canonical — no note (U35)', (unit) => {
        expect(unitClassNote(m, unit)).toBeUndefined();
    });

    it('the verdict this adapter asks for is CASE-SENSITIVE for exactly the T/t pair (U35)', () => {
        // ⚠️ Stated directly, and labelled: this asserts `recipe-core`'s contract that the adapter now
        // consults with the spelling as written. It is NOT a guard on the removed `.toLowerCase()` — see
        // this suite's docstring for why no return-value assertion can be.
        expect(classifyUnit('T')).toBe('canonical');
        expect(classifyUnit('t')).toBe('canonical');
        expect(normalizeUnit('T')).toBe('tablespoon');
        expect(normalizeUnit('t')).toBe('teaspoon');
        expect(unitClassNote(m, 'T')).toBeUndefined();
    });

    it.each(['handful', 'Handfuls', 'to taste', 'To Taste.'])('marks the subjective %j with its note', (unit) => {
        expect(unitClassNote(m, unit)).toBe(noteMessages.ingredientUnitSubjectiveNote);
    });

    it.each(['blorp', 'zzz', 'quux'])('marks the unrecognised %j with its note', (unit) => {
        expect(unitClassNote(m, unit)).toBe(noteMessages.ingredientUnitUnknownNote);
    });

    it('withholds the unknown note while the value is still a PREFIX of a real unit', () => {
        // A cook mid-word on the way to `cup` must not be told they are wrong. `c` and `cu` are prefixes;
        // `cux` is not, and is judged.
        expect(unitClassNote(m, 'c')).toBeUndefined();
        expect(unitClassNote(m, 'cu')).toBeUndefined();
        expect(unitClassNote(m, 'cux')).toBe(noteMessages.ingredientUnitUnknownNote);
    });

    it('withholds it for a CAPITALISED prefix too — the vocabulary is lower-case, the typing is not', () => {
        // ⛔ MUTATION GUARD for the naive repair: deleting the prefix test's own `.toLowerCase()` because
        // the classification above stopped folding. `UNIT_VOCABULARY` holds `cup`, not `Cup`, so a cook
        // typing `C` on the way to `Cups` would be told "Unrecognised unit" while still mid-word.
        expect(unitClassNote(m, 'C')).toBeUndefined();
        expect(unitClassNote(m, 'Cu')).toBeUndefined();
        expect(unitClassNote(m, 'MILLIL')).toBeUndefined();
        // And the boundary still holds: a capitalised NON-prefix is judged like any other.
        expect(unitClassNote(m, 'CUX')).toBe(noteMessages.ingredientUnitUnknownNote);
    });

    it('carries NO note for an absent or blank unit — that is a unitless line, not a wrong one', () => {
        expect(unitClassNote(m)).toBeUndefined();
        expect(unitClassNote(m, '')).toBeUndefined();
        expect(unitClassNote(m, '   ')).toBeUndefined();
    });
});

/**
 * `applyDraftAction` — the ONE entry point every recipe-draft transition goes through (DESIGN PATTERN:
 * Visitor, as an exhaustive switch over a discriminated union).
 *
 * ⛔ WHY IT REPLACES NINE EXPORTS. `remove{Ingredient,Step}At` and `update{Ingredient,Step}At` were the same
 * two functions over a different array field, `setDifficulty`/`setMealType` each re-spelled the omit-the-key
 * rule the filter model also carries, and a caller driving this draft had to learn nine signatures. Six field
 * components across two platforms imported them, so that nine-name interface was paid for twice over.
 *
 * These pin the collapsed interface, and every invariant the nine carried is re-asserted here rather than
 * assumed to have survived the move.
 */
describe('applyDraftAction — one entry point, every draft transition', () => {
    const base = (): RecipeFormValues => makeRecipeFormValues({});

    it('appends a resolved ingredient, carrying the section label forward', () => {
        const values = base();
        const line: ResolvedRecipeFormIngredient = {
            ...(makeRecipeFormValues({}).ingredients[0] as RecipeFormIngredient),
            ingredientId: 'food_1',
        };

        const next = applyDraftAction(values, { kind: 'appendResolvedIngredient', key: mintedLineKey('food_1'), line });

        expect(next.ingredients.length).toBe(values.ingredients.length + 1);
    });

    /**
     * §7.5.5: the group transitions are `ingredientGroups.ts`'s (tested there); this pins that the ONE entry point
     * routes each action to them, so a host never applies a group edit by a side door.
     */
    describe('the group transitions (§7.5.5)', () => {
        const grouped = (): RecipeFormValues => ({
            ...makeRecipeFormValues({}),
            ingredients: withLineKeys([
                { ingredientId: 'a', name: 'Salt', isUserEntered: false, quantity: 1 },
                { ingredientId: 'b', name: 'Oil', isUserEntered: false, quantity: 1, groupLabel: 'Sauce' },
                { ingredientId: 'c', name: 'Garlic', isUserEntered: false, quantity: 1, groupLabel: 'Sauce' },
            ]),
        });
        const names = (values: RecipeFormValues): string[] =>
            values.ingredients.map((line) => `${line.name ?? ''}/${line.groupLabel ?? '-'}`);

        it('moves a line inside its group', () => {
            const values = grouped();
            const key = values.ingredients[2]?.key;

            expect(key).toBeDefined();
            expect(names(applyDraftAction(values, { kind: 'moveIngredient', key: key!, direction: 'up' }))).toEqual([
                'Salt/-',
                'Garlic/Sauce',
                'Oil/Sauce',
            ]);
        });

        it('moves a line to a group', () => {
            const values = grouped();
            const key = values.ingredients[0]?.key;

            expect(
                names(applyDraftAction(values, { kind: 'moveIngredientToGroup', key: key!, group: 'Sauce' })),
            ).toEqual(['Oil/Sauce', 'Garlic/Sauce', 'Salt/Sauce']);
        });

        it('renames and removes a group', () => {
            const renamed = applyDraftAction(grouped(), {
                kind: 'renameIngredientGroup',
                from: 'Sauce',
                to: 'Dressing',
            });

            expect(names(renamed)).toEqual(['Salt/-', 'Oil/Dressing', 'Garlic/Dressing']);
            expect(names(applyDraftAction(renamed, { kind: 'removeIngredientGroup', label: 'Dressing' }))).toEqual([
                'Salt/-',
                'Oil/-',
                'Garlic/-',
            ]);
        });

        it('appends into the group the add field sits in, at the end of that group', () => {
            const line: ResolvedRecipeFormIngredient = {
                ingredientId: 'd',
                name: 'Pepper',
                isUserEntered: false,
                quantity: 1,
            };
            const next = applyDraftAction(grouped(), {
                kind: 'appendResolvedIngredient',
                key: mintedLineKey('pepper'),
                line,
                placement: { group: undefined },
            });

            // Placed in no group, explicitly: it does NOT inherit the last line's "Sauce".
            expect(names(next)).toEqual(['Salt/-', 'Pepper/-', 'Oil/Sauce', 'Garlic/Sauce']);
            expect(
                names(
                    applyDraftAction(grouped(), {
                        kind: 'appendResolvedIngredient',
                        key: mintedLineKey('pepper2'),
                        line,
                        placement: { group: 'Garnish' },
                    }),
                ),
            ).toEqual(['Salt/-', 'Oil/Sauce', 'Garlic/Sauce', 'Pepper/Garnish']);
        });
    });

    it.each(['ingredients', 'steps'] as const)('removes at an index within %s', (field) => {
        const values = applyDraftAction(base(), { kind: 'addStep' });
        const before = values[field].length;

        const next = applyDraftAction(values, { kind: 'removeAt', field, index: 0 });

        expect(next[field].length).toBe(before - 1);
    });

    /** REWRITTEN for §4a: the patch now reaches only the four fields the cook edits, so it patches the unit. */
    it('patches one ingredient at an index and leaves its siblings identical', () => {
        const values = base();
        const next = applyDraftAction(values, {
            kind: 'updateIngredientAt',
            index: 0,
            patch: { unit: 'cup' },
        });

        expect(next.ingredients[0]?.unit).toBe('cup');
        expect(next.ingredients.slice(1)).toEqual(values.ingredients.slice(1));
    });

    /**
     * `docs/design/ingredientStatusExplanation.md` §4a: the patch reaches only the fields the cook edits on a row: quantity, unit, the cook's own words, the note,
     * preparation and section (the words and the note joined 2026-11-08).
     * A patch that could set `ingredientId: null` is exactly the row U28 exists to prevent, so the binding is not a
     * key of the patch at all; re-pointing a line is `rebindIngredient`.
     */
    it('⛔ the field patch cannot name the binding (§4a)', () => {
        type Patch = Extract<DraftAction, { kind: 'updateIngredientAt' }>['patch'];

        expectTypeOf<keyof Patch>().toEqualTypeOf<
            'quantity' | 'unit' | 'displayText' | 'note' | 'preparation' | 'groupLabel'
        >();
    });

    it('patches one step at an index', () => {
        const values = applyDraftAction(base(), { kind: 'addStep' });
        const next = applyDraftAction(values, { kind: 'updateStepAt', index: 0, patch: { instruction: 'Stir' } });

        expect(next.steps[0]?.instruction).toBe('Stir');
    });

    it('adds a blank step', () => {
        const values = base();

        expect(applyDraftAction(values, { kind: 'addStep' }).steps.length).toBe(values.steps.length + 1);
    });

    it.each([
        ['difficulty', RecipeDifficulty.EASY],
        ['mealType', RECIPE_MEAL_TYPES[0]],
    ] as const)('sets and CLEARS %s by omitting the key, never carrying undefined', (field, value) => {
        const action = field === 'difficulty' ? 'setDifficulty' : 'setMealType';
        const set = applyDraftAction(base(), { kind: action, value } as never);

        expect(set[field]).toBe(value);

        const cleared = applyDraftAction(set, { kind: action, value: undefined } as never);

        // ⛔ OMITTED, not `undefined` — the same rule the filter model carries, for the same reason: an
        // explicit `undefined` reaches the wire and is not the absence the schema means.
        expect(field in cleared).toBe(false);
    });

    it('writes the LOWER bound through the ingredient patch — where NaN is the absent sentinel', () => {
        // ⚠️ The LOWER bound only, and named so. A "low and high alike" title over a low-only assertion makes
        // a suite look complete while covering half of it — and the skipped half is the one that could lose a
        // cook's amount. The upper bound is asserted separately below, because it is a
        // genuinely DIFFERENT transition: `quantity` is a required `number` so `NaN` means absent, while
        // `quantityHigh` is optional and absence must be the key's REMOVAL.
        const values = base();
        const low = applyDraftAction(values, { kind: 'setIngredientQuantityLow', index: 0, value: 2 });

        expect(low.ingredients[0]?.quantity).toBe(2);
    });

    it('⛔ never mutates the draft it is handed, on any action', () => {
        const before = applyDraftAction(base(), { kind: 'addStep' });
        const snapshot = structuredClone(before);

        applyDraftAction(before, { kind: 'addStep' });
        applyDraftAction(before, { kind: 'removeAt', field: 'steps', index: 0 });
        applyDraftAction(before, { kind: 'updateIngredientAt', index: 0, patch: { unit: 'x' } });
        applyDraftAction(before, {
            kind: 'rebindIngredient',
            key: before.ingredients[0]!.key,
            binding: { ingredientId: 'ing_other', name: 'Other', isUserEntered: false },
        });
        applyDraftAction(before, { kind: 'setDifficulty', value: undefined });
        applyDraftAction(before, { kind: 'setMealType', value: undefined });

        expect(before).toEqual(snapshot);
    });
});

/**
 * `restoreIngredientFields` — the row editor's Cancel. Addressed by key; puts back only the six edited fields, so a
 * food change made meanwhile (a rebind) survives, and a missing key changes nothing.
 */
describe('restoreIngredientFields (row editor Cancel)', () => {
    const lines = withLineKeys([
        { ingredientId: 'ing_a', name: 'A', quantity: 2, unit: 'cup', isUserEntered: false },
        { ingredientId: 'ing_b', name: 'B', quantity: 1, isUserEntered: false },
    ]);
    const values = makeRecipeFormValues({ ingredients: lines });
    const memento = captureLineFields(lines[0]!);

    it('restores the keyed line’s fields and leaves its sibling alone', () => {
        const edited = applyDraftAction(values, {
            kind: 'updateIngredientAt',
            index: 0,
            patch: { quantity: 9, note: 'x' },
        });
        const next = applyDraftAction(edited, { kind: 'restoreIngredientFields', key: lines[0]!.key, memento });

        expect(next.ingredients[0]).toEqual(lines[0]);
        expect(next.ingredients[1]).toBe(edited.ingredients[1]);
    });

    it('does not undo a rebind', () => {
        const rebound = applyDraftAction(values, {
            kind: 'rebindIngredient',
            key: lines[0]!.key,
            binding: { ingredientId: 'ing_new', name: 'New', isUserEntered: false, resolutionStatus: 'RESOLVED' },
        });
        const next = applyDraftAction(rebound, { kind: 'restoreIngredientFields', key: lines[0]!.key, memento });

        expect(next.ingredients[0]).toMatchObject({ ingredientId: 'ing_new', name: 'New' });
    });

    it('changes nothing for a key no line holds', () => {
        const next = applyDraftAction(values, { kind: 'restoreIngredientFields', key: seedLineKey(9, 9), memento });

        expect(next).toBe(values);
    });
});

/**
 * `rebindIngredient` — re-point ONE line at another binding (§4a, curated U15's details commit). Addressed by the
 * line's KEY, because it lands after a network call and a draft index can move under it. It replaces the binding's
 * fields and nothing the cook typed (§4b: quantity, unit, preparation and section are preserved).
 */
describe('rebindIngredient (§4a)', () => {
    const lines = withLineKeys([
        {
            ingredientId: 'ing_old',
            name: 'Beef brisket',
            quantity: 2,
            quantityHigh: 3,
            unit: 'lb',
            displayText: 'trimmed',
            note: '9 inch',
            preparation: 'sliced',
            groupLabel: 'For the braise',
            isUserEntered: false,
            resolutionStatus: 'NOT_FOUND',
            unresolvedReason: 'no_source_has_it',
            userCalories: 0,
        },
        { ingredientId: 'ing_sibling', name: 'Onion', quantity: 1, isUserEntered: false },
    ]);
    const values = makeRecipeFormValues({ ingredients: lines });
    const binding = {
        ingredientId: 'ing_new',
        name: 'Beef brisket',
        isUserEntered: false,
        resolutionStatus: 'RESOLVED',
    } as const;

    it('replaces the binding of the keyed line and keeps everything the cook wrote', () => {
        const next = applyDraftAction(values, { kind: 'rebindIngredient', key: lines[0]!.key, binding });
        const line = next.ingredients[0];

        expect(line).toMatchObject({ ...binding, key: lines[0]!.key });
        expect(line).toMatchObject({
            quantity: 2,
            quantityHigh: 3,
            unit: 'lb',
            displayText: 'trimmed',
            note: '9 inch',
            preparation: 'sliced',
            groupLabel: 'For the braise',
            userCalories: 0,
        });
        expect(next.ingredients[1]).toBe(values.ingredients[1]);
    });

    it('⛔ drops the OLD binding’s facts the new binding does not state (a stale reason would mis-route the row)', () => {
        const next = applyDraftAction(values, { kind: 'rebindIngredient', key: lines[0]!.key, binding });

        expect(next.ingredients[0]).not.toHaveProperty('unresolvedReason');
    });

    it('finds the line by key after a line above it was removed (an index would re-point the wrong line)', () => {
        const withAbove = makeRecipeFormValues({
            ingredients: [
                withLineKey({ ingredientId: 'ing_top', name: 'Salt', quantity: 1, isUserEntered: false }, 9),
                ...lines,
            ],
        });
        const removed = applyDraftAction(withAbove, { kind: 'removeAt', field: 'ingredients', index: 0 });

        const next = applyDraftAction(removed, { kind: 'rebindIngredient', key: lines[1]!.key, binding });

        expect(next.ingredients.map((line) => line.ingredientId)).toEqual(['ing_old', 'ing_new']);
    });

    it('returns the SAME draft when no line has the key (the line was removed while the call ran)', () => {
        expect(applyDraftAction(values, { kind: 'rebindIngredient', key: mintedLineKey('gone'), binding })).toBe(
            values,
        );
    });

    it('⛔ the binding names a food: a re-point to nothing is not expressible', () => {
        type Binding = Extract<DraftAction, { kind: 'rebindIngredient' }>['binding'];

        expectTypeOf<Binding['ingredientId']>().toEqualTypeOf<string>();
    });
});

/**
 * `removeIngredient` — remove ONE line by its KEY. A row's remove runs from a handler that may close over an earlier
 * draft (a held menu item, a commit that landed meanwhile), so it names the line, not a position, and meets the draft
 * as it is when it lands.
 */
describe('removeIngredient', () => {
    const lines = withLineKeys([
        { ingredientId: 'ing_salt', name: 'Salt', quantity: 1, isUserEntered: false },
        { ingredientId: 'ing_kale', name: 'Kale', quantity: 2, isUserEntered: false },
        { ingredientId: 'ing_rice', name: 'Rice', quantity: 3, isUserEntered: false },
    ]);
    const values = makeRecipeFormValues({ ingredients: lines });

    it('removes the keyed line and keeps the others as they are', () => {
        const next = applyDraftAction(values, { kind: 'removeIngredient', key: lines[1]!.key });

        expect(next.ingredients.map((line) => line.ingredientId)).toEqual(['ing_salt', 'ing_rice']);
        expect(next.ingredients[0]).toBe(values.ingredients[0]);
    });

    it('removes the keyed line even after a line above it went (an index would remove the wrong one)', () => {
        const removedAbove = applyDraftAction(values, { kind: 'removeIngredient', key: lines[0]!.key });

        const next = applyDraftAction(removedAbove, { kind: 'removeIngredient', key: lines[2]!.key });

        expect(next.ingredients.map((line) => line.ingredientId)).toEqual(['ing_kale']);
    });

    it('a key no line holds changes nothing', () => {
        const removed = applyDraftAction(values, { kind: 'removeIngredient', key: lines[1]!.key });

        expect(applyDraftAction(removed, { kind: 'removeIngredient', key: lines[1]!.key })).toBe(removed);
    });
});

/**
 * `moveStep` reorders without drag (SC 2.5.7, build spec §7.6): the step's whole value — instruction AND timer — moves,
 * and a move that would leave the list changes nothing.
 */
describe('moveStep', () => {
    const values = makeRecipeFormValues({
        steps: [{ instruction: 'One' }, { instruction: 'Two', timerSeconds: 60 }, { instruction: 'Three' }],
    });
    const order = (next: RecipeFormValues): string[] => next.steps.map((step) => step.instruction);

    it('moves a step up', () => {
        expect(order(applyDraftAction(values, { kind: 'moveStep', from: 1, to: 0 }))).toEqual(['Two', 'One', 'Three']);
    });

    it('moves a step down, timer and all', () => {
        const next = applyDraftAction(values, { kind: 'moveStep', from: 1, to: 2 });

        expect(order(next)).toEqual(['One', 'Three', 'Two']);
        expect(next.steps[2]).toBe(values.steps[1]);
    });

    it.each([
        [0, -1],
        [2, 3],
        [-1, 0],
        [3, 2],
        [1, 1],
    ])('from %i to %i changes nothing', (from, to) => {
        expect(applyDraftAction(values, { kind: 'moveStep', from, to })).toBe(values);
    });
});

/** `appendSteps` adds pasted steps at the end, in order, with no timer. */
describe('appendSteps', () => {
    const values = makeRecipeFormValues({ steps: [{ instruction: 'One', timerSeconds: 30 }] });

    it('appends each instruction as a step, after the existing ones', () => {
        const next = applyDraftAction(values, { kind: 'appendSteps', instructions: ['Two', 'Three'] });

        expect(next.steps).toEqual([
            { instruction: 'One', timerSeconds: 30 },
            { instruction: 'Two' },
            { instruction: 'Three' },
        ]);
        expect(next.steps[0]).toBe(values.steps[0]);
    });

    it('appending nothing changes nothing', () => {
        expect(applyDraftAction(values, { kind: 'appendSteps', instructions: [] })).toBe(values);
    });
});

/** `setStepTimer` sets a step's timer, and clearing it REMOVES the key (the omit-never-undefined convention). */
describe('setStepTimer', () => {
    const values = makeRecipeFormValues({ steps: [{ instruction: 'One', timerSeconds: 30 }, { instruction: 'Two' }] });

    it('sets a timer', () => {
        expect(applyDraftAction(values, { kind: 'setStepTimer', index: 1, seconds: 90 }).steps[1]).toEqual({
            instruction: 'Two',
            timerSeconds: 90,
        });
    });

    it('clearing removes the key rather than storing undefined', () => {
        const step = applyDraftAction(values, { kind: 'setStepTimer', index: 0 }).steps[0];

        expect(step).toEqual({ instruction: 'One' });
        expect(step !== undefined && 'timerSeconds' in step).toBe(false);
    });

    it('leaves the other steps as they are', () => {
        expect(applyDraftAction(values, { kind: 'setStepTimer', index: 1, seconds: 5 }).steps[0]).toBe(values.steps[0]);
    });
});

/** The chip input's comma rule: values before the last comma are finished; the rest is still being typed. */
describe('splitAtCommas / addChips', () => {
    it.each<[string, readonly string[], string]>([
        ['easy', [], 'easy'],
        ['easy,', ['easy'], ''],
        ['a, b, c', ['a', ' b'], ' c'],
        [',', [''], ''],
    ])('splits "%s"', (text, finished, rest) => {
        expect(splitAtCommas(text)).toEqual({ finished, rest });
    });

    it('adds each value in turn, trimmed, dropping blanks and duplicates in any case', () => {
        expect(addChips(['Quick'], [' a ', '', 'QUICK', 'b', 'A'])).toEqual(['Quick', 'a', 'b']);
    });
});

/**
 * The "Who can see it" rule, REWRITTEN for ADR-0073 / the owner ruling of 2026-10-26, then for ADR-0077 section 6 ("Any
 * cook, using a slot"): the premium rule is gone, so every recipe, an imported public-web one included, is under a free
 * cook's private SLOTS (or `privateOnly` for a book or paid-site recipe). Public is never final, so leaving a held Private
 * asks to confirm only where there is a cost worth stating.
 */
describe('visibilityChoice', () => {
    const slots = (standing: RecipePrivateFacts['standing']): RecipePrivateFacts => ({
        rule: 'slots',
        standing,
        state: 'hidden',
    });
    const OPEN = { kind: 'open', used: 49, limit: 50, left: 1 } as const;
    const FULL = { kind: 'full', used: 50, limit: 50 } as const;

    it.each([
        // current, chosen, saved, facts, expected
        // Slots rule.
        [
            'slots: public to private with a slot free',
            'public',
            'private',
            'public',
            slots(OPEN),
            { visibility: 'private' },
        ],
        [
            'slots: public to private, Pro',
            'public',
            'private',
            'public',
            slots({ kind: 'unlimited' }),
            { visibility: 'private' },
        ],
        [
            'slots: public to private, standing unknown (the server decides)',
            'public',
            'private',
            'public',
            slots({ kind: 'unknown' }),
            { visibility: 'private' },
        ],
        [
            'slots: public to private, loading (the server decides)',
            'public',
            'private',
            'public',
            slots({ kind: 'loading' }),
            { visibility: 'private' },
        ],
        // Full: the field already shows the refusal and its ways forward, so the choice changes nothing.
        ['slots: public to private with every slot used', 'public', 'private', 'public', slots(FULL), undefined],
        // Leaving a held Private frees a slot, which is worth saying first - for a cook with slots.
        ['slots: leave held Private, slot free', 'private', 'public', 'private', slots(OPEN), 'confirmPublic'],
        ['slots: leave held Private, all used', 'private', 'public', 'private', slots(FULL), 'confirmPublic'],
        [
            'slots: leave held Private, Pro',
            'private',
            'public',
            'private',
            slots({ kind: 'unlimited' }),
            { visibility: 'public' },
        ],
        // Back to what the server holds needs nothing, even with every slot used (the recipe holds its own).
        [
            'slots: back to a held Private, all used',
            'public',
            'private',
            'private',
            slots(FULL),
            { visibility: 'private' },
        ],
        ['no change: public stays public', 'public', 'public', 'public', slots(OPEN), undefined],
        ['no change: private stays private', 'private', 'private', 'private', slots(OPEN), undefined],
    ] as const)('%s', (_label, current, chosen, saved, facts, expected) => {
        expect(visibilityChoice(current, chosen, saved, facts, 'none')).toEqual(expected);
    });

    it('REWRITTEN for ADR-0077 section 6: an imported public-web recipe takes the slots path (applies with a slot free, refuses none when unknown)', () => {
        const rule = privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null);

        expect(
            visibilityChoice('public', 'private', 'public', { rule, standing: OPEN, state: 'upsell' }, 'none'),
        ).toEqual({
            visibility: 'private',
        });
        expect(
            visibilityChoice('public', 'private', 'public', { rule, standing: FULL, state: 'upsell' }, 'none'),
        ).toBeUndefined();
    });
});

describe('visibilityFieldOf', () => {
    const v = editorMessages.en.visibility;
    const OPEN = { kind: 'open', used: 38, limit: 50, left: 12 } as const;
    const FULL = { kind: 'full', used: 50, limit: 50 } as const;
    const refusalLines = recipeActionMessages.en.publicRefusal;
    const base = {
        saved: RecipeVisibility.PUBLIC,
        draft: RecipeVisibility.PUBLIC,
        refusal: undefined,
        messages: v,
        refusalLines,
        publicRefusal: 'none' as const,
    };
    const slots = (
        standing: RecipePrivateFacts['standing'],
        state: PaidFeatureState = 'upsell',
    ): RecipePrivateFacts => ({
        rule: 'slots',
        standing,
        state,
    });
    const privateCard = (model: ReturnType<typeof visibilityFieldOf>) => model.options[1];
    const publicCard = (model: ReturnType<typeof visibilityFieldOf>) => model.options[0];

    describe('a recorded source holds Public out (ADR-0095)', () => {
        it('refuses Public with the held note, shows Private, and says the note only in this case', () => {
            const model = visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal: 'sourceConflict' });

            expect(publicCard(model)).toMatchObject({ refused: true, note: refusalLines.sourceConflict });
            expect(model.shown).toBe(RecipeVisibility.PRIVATE);
        });

        it.each([
            ['a draft that still holds a link', 'policy.webPage', refusalLines.policyWebPage],
            ['a book recipe', 'policy.book', refusalLines.policyBook],
            ['a paid-site recipe', 'policy.paidSite', refusalLines.policyPaidSite],
        ] as const)('says the reason’s own line for %s', (_name, publicRefusal, line) => {
            const privateOnly: RecipePrivateFacts = {
                rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, 'public_web'),
                standing: OPEN,
                state: 'upsell',
            };

            expect(publicCard(visibilityFieldOf({ ...base, facts: privateOnly, publicRefusal })).note).toBe(line);
        });

        it('does not refuse Public for a recipe that is not held', () => {
            expect(publicCard(visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal: 'none' })).refused).toBe(
                false,
            );
        });
    });

    describe('the passive line beside Public', () => {
        const LINE =
            'By making this public, you confirm it’s your own recipe in your own words, or that you have the right to share it.';

        it('is under the Public card when it is offered and the line was given', () => {
            expect(visibilityFieldOf({ ...base, facts: slots(OPEN), confirmLine: LINE }).confirmLine).toBe(LINE);
        });

        it('is absent when none was given (a sheet will open instead)', () => {
            expect(visibilityFieldOf({ ...base, facts: slots(OPEN) }).confirmLine).toBeUndefined();
        });

        it('is absent when Public is refused: nothing is confirmed there', () => {
            expect(
                visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal: 'sourceConflict', confirmLine: LINE })
                    .confirmLine,
            ).toBeUndefined();
        });
    });

    it('says how many slots are left, from the server numbers, where Private is chosen from', () => {
        const model = visibilityFieldOf({ ...base, facts: slots(OPEN) });

        expect(privateCard(model).note).toBe('12 of 50 private slots left');
        expect(model.slotsFull).toBeUndefined();
    });

    it('REWRITTEN for ADR-0077 section 6: an imported public-web recipe shows the slots line, an offered Private and no Pro way', () => {
        const facts: RecipePrivateFacts = {
            rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null),
            standing: OPEN,
            state: 'upsell',
        };
        const model = visibilityFieldOf({ ...base, facts });

        expect(privateCard(model).note).toBe('12 of 50 private slots left');
        expect(privateCard(model).refused).toBe(false);
        expect(model.slotsFull).toBeUndefined();
    });

    it('when Private is chosen on a recipe not yet private, says it uses 1 slot and what is left after it', () => {
        const model = visibilityFieldOf({ ...base, draft: RecipeVisibility.PRIVATE, facts: slots(OPEN) });

        expect(privateCard(model).note).toBe('This recipe uses 1 slot. 11 of 50 left after it.');
    });

    it('a recipe already private holds its slot: it shows the count as it is, not a second slot used', () => {
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts: slots(OPEN),
        });

        expect(privateCard(model).note).toBe('12 of 50 private slots left');
    });

    it('Pro shows no count at all', () => {
        const model = visibilityFieldOf({ ...base, facts: slots({ kind: 'unlimited' }) });

        expect(privateCard(model).note).toBeUndefined();
        expect(model.slotsFull).toBeUndefined();
    });

    it('says it is checking while the standing loads, and nothing when the read failed', () => {
        expect(privateCard(visibilityFieldOf({ ...base, facts: slots({ kind: 'loading' }) })).note).toBe(
            'Checking your private slots…',
        );
        expect(privateCard(visibilityFieldOf({ ...base, facts: slots({ kind: 'unknown' }) })).note).toBeUndefined();
    });

    /**
     * ADDED for the owner ruling of 2026-10-26 (ADR-0073 section 12): a draft holds no slot, so the Private card of a
     * draft says so instead of counting or refusing, and a draft whose Publish was refused for want of a slot shows the
     * real refusal (the standing the editor then passes is the cook's own).
     */
    it('⛔ a private DRAFT shows no count and no refusal, even with every slot used: it says a draft uses no slot', () => {
        const model = visibilityFieldOf({
            ...base,
            draft: RecipeVisibility.PRIVATE,
            facts: slots({ kind: 'draft' }),
        });

        expect(privateCard(model).note).toBe(v.slotsDraft);
        expect(model.slotsFull).toBeUndefined();
        expect(model.shown).toBe(RecipeVisibility.PRIVATE);
    });

    it('a private draft made public costs nothing to say (it frees no slot)', () => {
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts: slots({ kind: 'draft' }),
        });

        expect(publicCard(model).note).toBeUndefined();
    });

    it('a draft whose Publish was refused shows the refusal and its ways forward, and keeps Private chosen', () => {
        const model = visibilityFieldOf({ ...base, draft: RecipeVisibility.PRIVATE, facts: slots(FULL, 'hidden') });

        expect(privateCard(model).note).toBe('Not available. All 50 of your private slots are in use.');
        expect(model.slotsFull?.ways.map((way) => way.id)).toEqual(['makePublic', 'delete']);
        expect(model.shown).toBe(RecipeVisibility.PRIVATE);
    });

    it('with every slot used, refuses Private with the total, and offers the ways forward (Pro among them under the upsell)', () => {
        const model = visibilityFieldOf({ ...base, facts: slots(FULL, 'upsell') });

        expect(privateCard(model).note).toBe('Not available. All 50 of your private slots are in use.');
        expect(model.slotsFull).toEqual({
            title: 'To keep this recipe private',
            ways: [
                { id: 'makePublic', label: 'Make a private recipe public', detail: 'It frees its slot' },
                { id: 'delete', label: 'Delete a private recipe', detail: 'It frees its slot' },
                { id: 'premium', label: 'Get Pro', detail: 'Private recipes with no limit' },
            ],
        });
    });

    it.each(['hidden', 'loading'] as const)(
        'hides the Pro way when paid features are %s (no sale where none is shown)',
        (state) => {
            const ways = visibilityFieldOf({ ...base, facts: slots(FULL, state) }).slotsFull?.ways.map((way) => way.id);

            expect(ways).toEqual(['makePublic', 'delete']);
        },
    );

    it('a downgraded cook over the limit is told the limit, not their larger count', () => {
        const model = visibilityFieldOf({ ...base, facts: slots({ kind: 'full', used: 60, limit: 50 }) });

        expect(privateCard(model).note).toBe('Not available. All 50 of your private slots are in use.');
    });

    it('a recipe already private shows no refusal even with every slot used: it holds its own', () => {
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts: slots(FULL),
        });

        expect(model.slotsFull).toBeUndefined();
    });

    it('⛔ a private recipe made public says it frees a slot, and never that public is final', () => {
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts: slots(OPEN),
        });

        expect(publicCard(model).note).toBe(
            'This frees one of your private slots. To make it private again, you need a free slot.',
        );
        expect(publicCard(model).note).not.toMatch(/won.t be able|may not be able/u);
    });

    // REWRITTEN: this pinned "the card says nothing and Public applies". A book or paid-site recipe can never be public
    // (004 FR-014a; the server refuses it), so the card now says WHY it is refused and choosing it applies nothing.
    it.each([
        ['a book recipe', 'policy.book', refusalLines.policyBook],
        ['a paid-site recipe', 'policy.paidSite', refusalLines.policyPaidSite],
    ] as const)(
        '⛔ %s: the Public card is refused with the reason, and choosing it applies nothing',
        (_name, publicRefusal, line) => {
            const facts: RecipePrivateFacts = { rule: 'privateOnly', standing: OPEN, state: 'upsell' };
            const model = visibilityFieldOf({
                ...base,
                saved: RecipeVisibility.PRIVATE,
                draft: RecipeVisibility.PRIVATE,
                facts,
                publicRefusal,
            });

            expect(publicCard(model).refused).toBe(true);
            expect(publicCard(model).note).toBe(line);
            expect(visibilityChoice('private', 'public', 'private', facts, publicRefusal)).toBeUndefined();
        },
    );

    it('the Public card is never refused under the slots rule, an imported public-web recipe included', () => {
        const facts: RecipePrivateFacts = {
            rule: privateRuleForDraft(RecipeSourceType.IMPORTED_PUBLIC, null),
            standing: OPEN,
            state: 'upsell',
        };
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts,
        });

        expect(publicCard(model).refused).toBe(false);
    });

    it('describes only the Public card as refused', () => {
        const facts: RecipePrivateFacts = { rule: 'privateOnly', standing: OPEN, state: 'upsell' };
        const model = visibilityFieldOf({
            ...base,
            saved: RecipeVisibility.PRIVATE,
            draft: RecipeVisibility.PRIVATE,
            facts,
        });

        expect(privateCard(model).refused).toBe(false);
    });

    it('over the limit: the slots view carries the overLimit sentence and a Pro link only under the upsell', () => {
        const over = { kind: 'full', used: 60, limit: 50 } as const;
        const viewOf = (state: PaidFeatureState, standing: RecipePrivateFacts['standing'] = over) =>
            visibilityFieldOf({ ...base, facts: { rule: 'slots', standing, state } }).slotsFull;

        expect(viewOf('upsell')?.overLimit).toEqual({
            text: 'You have 60 private recipes and 50 private slots. They stay private. To make another recipe private, first bring your private recipes under 50.',
            premiumLink: 'About Pro',
        });
        expect(viewOf('hidden')?.overLimit?.premiumLink).toBeUndefined();
        expect(viewOf('upsell')?.ways.map((way) => way.id)).toEqual(['makePublic', 'delete']);
        // At exactly the limit it is "all in use", not "over".
        expect(viewOf('upsell', { kind: 'full', used: 50, limit: 50 })?.overLimit).toBeUndefined();
    });

    it('a kept draft Private the slots refuse is shown as Public, with the slots sentence', () => {
        const model = visibilityFieldOf({
            ...base,
            draft: RecipeVisibility.PRIVATE,
            refusal: 'slots',
            facts: slots(FULL),
        });

        expect(model.shown).toBe(RecipeVisibility.PUBLIC);
        expect(publicCard(model).note).toBe('Not available. All 50 of your private slots are in use.');
    });
});

describe('cuisineSuggestions (cuisineField.md §2: word-start matching, aliases, starts-with first)', () => {
    it('suggests all 90 entries, in the list order, for an empty or blank field', () => {
        expect(cuisineSuggestions('')).toEqual([...CUISINES]);
        expect(cuisineSuggestions('   ')).toHaveLength(90);
    });

    it.each([
        // The examples §2 states, checked there by a script over the list.
        ['can', ['Canadian', 'Cantonese']],
        ['mex', ['Mexican', 'Tex-Mex']],
        ['south', ['South African', 'Southern']],
        ['am', ['American', 'Native American']],
        ['ind', ['Indian', 'Indonesian']],
        // `includes` gave half the list here; a word start gives nothing.
        ['an', []],
        // Case, spacing, dashes and marks fold away.
        ['  FRE ', ['French']],
        ['tex mex', ['Tex-Mex']],
        ['middle   ea', ['Middle Eastern']],
        ['eastern', ['Middle Eastern']],
        ['créo', ['Creole']],
        // An alias suggests its entry, once.
        ['szech', ['Sichuan']],
        ['iran', ['Persian']],
        ['scandi', ['Nordic']],
    ])('suggests %j as %j', (typed, expected) => {
        expect(cuisineSuggestions(typed)).toEqual(expected);
    });

    it.each([
        ['f', ['Filipino', 'French', 'Soul food']],
        ['r', ['Romanian', 'Russian', 'Puerto Rican']],
        [
            'a',
            [
                'Afghan',
                'Algerian',
                'American',
                'Argentinian',
                'Armenian',
                'Australian',
                'Austrian',
                'Native American',
                'South African',
            ],
        ],
    ])('puts names that START with %j before names that match at a later word: %j', (typed, expected) => {
        expect(cuisineSuggestions(typed)).toEqual(expected);
    });

    it('suggests nothing for a custom cuisine: the field keeps the text, and the host offers "Use"', () => {
        expect(cuisineSuggestions('Nyonya')).toEqual([]);
        expect(cuisineSuggestions('Grandma’s Secret Blend')).toEqual([]);
    });
});

/**
 * Board P6 (plan makePublicRefusalNotice U3, KTD-5, designer DF-3): the editor's Public card, its choice and its send read
 * the SAME reason the recipe page reads (`publicRefusalOf`), so a recipe the server refuses is never offered Public here.
 */
describe('the editor reads one reason for the Public card and the choice (P6)', () => {
    const v = editorMessages.en.visibility;
    const lines = recipeActionMessages.en.publicRefusal;
    const OPEN = { kind: 'open', used: 38, limit: 50, left: 12 } as const;
    const FULL = { kind: 'full', used: 50, limit: 50 } as const;
    const base = {
        saved: RecipeVisibility.PUBLIC,
        draft: RecipeVisibility.PUBLIC,
        refusal: undefined,
        messages: v,
        refusalLines: lines,
    };
    const slots = (standing: RecipePrivateFacts['standing']): RecipePrivateFacts => ({
        rule: 'slots',
        standing,
        state: 'upsell',
    });
    const REASONS = [
        ['fromPerson', lines.fromPerson],
        ['unrecognised', lines.unrecognised],
        ['policy.webPage', lines.policyWebPage],
        ['policy.book', lines.policyBook],
        ['policy.paidSite', lines.policyPaidSite],
        ['sourceConflict', lines.sourceConflict],
    ] as const;

    it.each(REASONS)(
        '%s: Public is refused with that line, Private is shown, and no confirm line is drawn',
        (publicRefusal, line) => {
            const model = visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal, confirmLine: 'LINE' });

            expect(model.options[0]).toMatchObject({ refused: true, note: line });
            expect(model.shown).toBe(RecipeVisibility.PRIVATE);
            expect(model.confirmLine).toBeUndefined();
        },
    );

    it('none: Public is offered, not refused', () => {
        const model = visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal: 'none' });

        expect(model.options[0].refused).toBe(false);
    });

    it('a stored "From another person" recipe whose rule is slots still refuses Public', () => {
        const model = visibilityFieldOf({ ...base, facts: slots(OPEN), publicRefusal: 'fromPerson' });

        expect(model.options[0]).toMatchObject({ refused: true, note: lines.fromPerson });
    });

    // (a) the web-page case is the stored shape it really has: rule `privateOnly` (slots do not apply) with the standing full.
    it.each([
        ['fromPerson', 'slots', lines.fromPerson],
        ['policy.webPage', 'privateOnly', lines.policyWebPage],
    ] as const)(
        'both cards refused (%s, no private slot left): the reason on Public, Private shown with its slots note and the ways forward, no confirm line',
        (publicRefusal, rule, line) => {
            const facts: RecipePrivateFacts = { rule, standing: FULL, state: 'upsell' };
            const model = visibilityFieldOf({ ...base, facts, publicRefusal, confirmLine: 'LINE' });

            expect(model.shown).toBe(RecipeVisibility.PRIVATE);
            expect(model.options[0]).toMatchObject({ refused: true, note: line });
            expect(model.options[1].note).toBe('Not available. All 50 of your private slots are in use.');
            // (b) exact: a dropped or reordered way is a failure.
            expect(model.slotsFull?.ways.map((way) => way.id)).toEqual(['makePublic', 'delete', 'premium']);
            expect(model.confirmLine).toBeUndefined();
        },
    );

    it.each(REASONS)('%s: choosing Public changes nothing', (publicRefusal) => {
        expect(visibilityChoice('private', 'public', 'private', slots(OPEN), publicRefusal)).toBeUndefined();
    });

    it('none: choosing Public from a held Private still asks to confirm', () => {
        expect(visibilityChoice('private', 'public', 'private', slots(OPEN), 'none')).toBe('confirmPublic');
    });
});

/** The two leaves of "Who can see it" draw a card from this one answer, so they cannot rank the states differently. */
describe('visibilityCardStateOf', () => {
    it.each([
        ['resting', false, false],
        ['chosen', false, true],
        ['refused', true, false],
        // A card that cannot be chosen is never drawn as the one in force.
        ['refused', true, true],
    ] as const)('is %s when refused is %s and chosen is %s', (state, refused, chosen) => {
        expect(visibilityCardStateOf({ refused }, chosen)).toBe(state);
    });
});
