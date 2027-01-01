// @vitest-environment jsdom
/**
 * Component tests for the WEB Ingredients section body (build spec §7.5): quiet read rows and their `⋯` (§7.5.1), the
 * row editor as a sheet below a 600 container and inline from 600 (§7.5.2), the add field (§7.5.3), Paste a list in the
 * empty section (§7.5.4), the groups (§7.5.5) and the running total (§7.5.6).
 *
 * REWRITTEN for the UI overhaul's read rows. The previous suite pinned the row as a strip of inline fields with a state
 * glyph on every row, a direct Remove and a group field; those are gone by design. Where its coverage went:
 *  - per-state glyph, status word and tint cases → the fixture table below (second line, then the panel through the
 *    attention line or Food details), and `rowSecondLine.test.ts` / `ingredientRowView.test.ts` for the rules;
 *  - "Remove is direct" and the field-width (W-1) classes → deleted (Remove is a `⋯` item, `rowMenu.test.ts`; the fields
 *    moved into the row editor, sized here);
 *  - the name as a read-only group → the open control "Edit {amount} {food}".
 * Issue #144: the amount and the food are one text run joined by an ordinary space (the column is gone), so the two
 * `textContent` expectations below carry that space; `RecipeIngredientsFields.rowRun` owns the structure.
 *
 * ⛔ U28's control sweep is kept: whatever a cook can press or type here, no line may lose its food and the list may
 * never grow. It is STATEFUL, so what a test types comes back as new `values`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';

import { LocaleProvider } from '@commise/i18n/react';
import { FoodResolutionStatus } from '@kitchensink/recipe-core';

import { RecipeIngredientsFields } from '../RecipeIngredientsFields.js';
import type { RecipeFormErrors } from '../validate.js';
import { type RecipeFormIngredient, type RecipeFormValues, defaultRecipeFormValues } from '../values.js';
import { recipeFormMessages } from '../messages.js';
import { editorMessages } from '../../editor/messages.js';
import { recipeMessages } from '../../messages.js';
import {
    makeIngredientNutrition,
    makeLookupRetry,
    makeIngredientRowEditor,
    withLineKeys,
    type UnkeyedFormIngredient,
} from '../../__fixtures__/index.js';
import { useFakeRowEditor } from '../../__fixtures__/useFakeRowEditor.js';
import type { LookupRetry } from '../ingredientStatus.js';
import type { IngredientNutrition, LookupEntry } from '../nutritionLookup.js';
import type { DraftAction } from '../draftAction.js';
import { expectDesignSystemButton } from '../../__tests__/designSystemButton.js';
import { seedLineKey, type IngredientLineKey } from '../lineKey.js';
import { ingredientRowId } from '../fieldIds.js';
import { applyDraftAction } from '../props.js';
import { toCreateRecipeInput } from '../wire.js';
import { type IngredientsPasteView } from '../props.js';
import type { IngredientRowEditor } from '../../hooks/useIngredientRowEditor.js';
import type { ContainerClass } from '@commise/ui/container-class';

const layout = vi.hoisted(() => ({ container: 'narrow' as ContainerClass, widthPx: undefined as number | undefined }));

vi.mock('../../layout/useMainContainerClass.js', () => ({
    useMainContainerClass: () => layout.container,
}));
vi.mock('../../layout/useMainContainerWidth.js', () => ({
    // Wide enough for the inline editor (43 rem) when the case says a regular or wide container.
    useMainContainerWidth: () => layout.widthPx ?? { narrow: 390, regular: 800, wide: 1000 }[layout.container],
}));

// The page's scroll host, where a case gives one: only the start of a row a link names is read from it here.
const host = vi.hoisted(() => ({
    start: undefined as undefined | ((id: string) => boolean),
    field: undefined as undefined | ((id: string) => boolean),
}));

vi.mock('@commise/ui/scroll-host', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/ui/scroll-host')>()),
    useOptionalScrollHost: () =>
        host.start === undefined && host.field === undefined
            ? null
            : { scrollToStart: host.start, scrollToField: host.field },
}));
// Rows 6 and 7's panel searches the line's words through the progressive food search. This suite pins the panel's frame,
// not that search, which `RecipeIngredientsFields.rowEditor` and `rowEditor.integration` own.
vi.mock('../../hooks/ingredientSuggestionSource.js', () => ({
    useIngredientSuggestionSource: () => ({
        read: { kind: 'asking', resumed: false, answer: { database: undefined, sources: [], complete: false } },
        refetch: () => undefined,
    }),
}));

/**
 * Tall enough for the inline row editor at the default text size (`INLINE_EDITOR_MIN_VIEWPORT_REM`, 46 rem = 736 px), so
 * a test that means "inline" gets it, set here so no test leans on jsdom's own height.
 */
const TALL_WINDOW_PX = 800;

beforeEach(() => {
    layout.container = 'narrow';
    layout.widthPx = undefined;
    host.start = undefined;
    host.field = undefined;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: TALL_WINDOW_PX });
});
afterEach(cleanup);

const en = recipeFormMessages.en;
const editor = editorMessages.en;
const standIns = recipeMessages.en.ingredientLineName;
const noop = (): void => undefined;
const FOUND: LookupEntry = {
    state: 'found',
    catalog: { caloriesPer100g: 364, proteinGPer100g: 10, carbsGPer100g: 76, fatGPer100g: 1 },
};
const NUTRITION = makeIngredientNutrition();
const LOOKUP_RETRY = makeLookupRetry();

const valuesWith = (ingredients: RecipeFormValues['ingredients']): RecipeFormValues => ({
    ...defaultRecipeFormValues(),
    ingredients,
});

const RICE: UnkeyedFormIngredient = {
    ingredientId: 'ing_1',
    foodId: 'food_rice',
    name: 'Arborio rice',
    quantity: 300,
    unit: 'g',
    isUserEntered: false,
    resolutionStatus: FoodResolutionStatus.RESOLVED,
};
const NO_FOOD: UnkeyedFormIngredient = { ingredientId: null, name: 'Kale', quantity: 1, isUserEntered: false };

interface LeafOverrides {
    readonly values?: RecipeFormValues;
    readonly errors?: RecipeFormErrors;
    readonly onChange?: (next: RecipeFormValues) => void;
    readonly nutrition?: IngredientNutrition;
    readonly lookupRetry?: LookupRetry;
    readonly rowEditor?: IngredientRowEditor;
    readonly paste?: IngredientsPasteView;
}

const leafElement = (over: LeafOverrides = {}) => (
    <RecipeIngredientsFields
        values={over.values ?? valuesWith(withLineKeys([RICE]))}
        {...(over.errors === undefined ? {} : { errors: over.errors })}
        onChange={over.onChange ?? noop}
        nutrition={over.nutrition ?? NUTRITION}
        lookupRetry={over.lookupRetry ?? LOOKUP_RETRY}
        rowEditor={over.rowEditor ?? makeIngredientRowEditor()}
        {...(over.paste === undefined ? {} : { paste: over.paste })}
    />
);

const renderLeaf = (over: LeafOverrides = {}) => render(leafElement(over));

/**
 * A stateful host: the draft feeds back, the row editor's entry moves over the real pure model, and its `dispatch`
 * applies the draft transitions it is handed (a Remove).
 */
const StatefulLeaf: FC<{
    readonly initial: readonly UnkeyedFormIngredient[];
    readonly seen?: RecipeFormValues[];
    readonly nutrition?: IngredientNutrition;
    readonly dispatched?: DraftAction[];
    /** A row editor to open on arrival (`RecipeIngredientsFieldsProps.arrivalLine`, found). */
    readonly initialLine?: IngredientLineKey;
    /** The cook's original lines by key, for a line that needs review. */
    readonly originalLines?: ReadonlyMap<IngredientLineKey, string>;
}> = ({ initial, seen, nutrition, dispatched, initialLine, originalLines }) => {
    const [values, setValues] = useState(() => valuesWith(withLineKeys(initial)));

    const change = (next: RecipeFormValues): void => {
        seen?.push(next);
        setValues(next);
    };

    const rowEditor = useFakeRowEditor(values.ingredients, {
        editor: {
            // The editor's own transition, applied to the draft as it is when it runs, as `useRecipeEditor` applies it.
            dispatch: (action) => {
                dispatched?.push(action);
                setValues((current) => {
                    const next = applyDraftAction(current, action);

                    seen?.push(next);

                    return next;
                });
            },
        },
    });

    return (
        <RecipeIngredientsFields
            values={values}
            onChange={change}
            nutrition={nutrition ?? NUTRITION}
            lookupRetry={LOOKUP_RETRY}
            rowEditor={rowEditor}
            {...(initialLine === undefined ? {} : { arrivalLine: { kind: 'found', key: initialLine } as const })}
            {...(originalLines === undefined ? {} : { originalLines })}
        />
    );
};

const ingredientList = (): HTMLElement => screen.getByRole('list', { name: editor.index.sections.ingredients });
const rowItems = (list: HTMLElement = ingredientList()): HTMLElement[] => within(list).getAllByRole('listitem');

const openMenu = async (user: ReturnType<typeof userEvent.setup>, food: string): Promise<HTMLElement> => {
    await user.click(screen.getByRole('button', { name: `Actions for ${food}` }));

    return screen.getByRole('menu');
};

const itemNames = (menu: HTMLElement): string[] =>
    within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent ?? '');

describe('RecipeIngredientsFields (web) — the states (§7.5.1, §7.9)', () => {
    it('EMPTY: says so, and offers the add field named "Add an ingredient" with its hint', () => {
        renderLeaf({ values: valuesWith([]) });

        expect(screen.getByText(en.noIngredients)).toBeTruthy();
        expect(screen.queryByRole('list', { name: editor.index.sections.ingredients })).toBeNull();
        expect(screen.getByRole('combobox', { name: editor.ingredients.addLabel })).toBeTruthy();
    });

    // A-007 / E13 (build spec §7.4: "Every field has a visible FieldLabel. Placeholders are examples only"): the name and
    // the amount-first hint are DRAWN, not only spoken.
    it('EMPTY: draws the add field’s label and its hint where the cook can read them', () => {
        renderLeaf({ values: valuesWith([]) });

        const label = screen.getByText(editor.ingredients.addLabel, { selector: 'label' });
        const hint = screen.getByText(editor.ingredients.addHint);

        expect(label.getAttribute('for')).toBe(screen.getByRole('combobox', { name: editor.ingredients.addLabel }).id);
        expect(hint.closest('.sr-only')).toBeNull();
        expect(
            screen.getByRole('combobox', { name: editor.ingredients.addLabel }).getAttribute('placeholder'),
        ).toBeNull();
    });

    it('POPULATED: one list named "Ingredients", one item per line, each read amount first', () => {
        renderLeaf({
            values: valuesWith(
                withLineKeys([
                    { ...RICE, preparation: 'rinsed' },
                    {
                        ...RICE,
                        ingredientId: 'ing_2',
                        foodId: 'food_salt',
                        name: 'Salt',
                        quantity: Number.NaN,
                        unit: '',
                    },
                ]),
            ),
        });

        const [rice, salt] = rowItems();

        expect(within(rice!).getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' }).textContent).toBe(
            '300\u00A0g Arborio rice\u00A0· , rinsed',
        );
        // No amount: the column is empty, never an invented "1" (F5).
        expect(within(salt!).getByRole('button', { name: 'Edit Salt' }).textContent).toBe('Salt');
    });

    /**
     * UI Designer condition: a screen reader never says the "·". It hears a comma instead, from visually hidden
     * text, and the no-break space keeps the "·" on the name's line.
     */
    it('POPULATED: the "·" before a preparation is hidden from a screen reader, which hears a comma', () => {
        renderLeaf({ values: valuesWith(withLineKeys([{ ...RICE, preparation: 'rinsed' }])) });

        const [rice] = rowItems();
        const button = within(rice!).getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' });
        const dot = within(button).getByText((_, element) => element?.textContent === '\u00A0· ');
        const comma = within(button).getByText((_, element) => element?.textContent === ', ');

        expect(dot.getAttribute('aria-hidden')).toBe('true');
        expect(comma.getAttribute('aria-hidden')).toBeNull();
        expect(comma.className).toContain('sr-only');
    });

    /**
     * New (designer must-fix, 2026-11-14): the row reads like the recipe page. A WORD unit takes the plural of the amount
     * ("7 cups", not "7 cup"), one stays singular, and a symbol keeps its spelling.
     */
    it.each([
        { quantity: 7, unit: 'cup', read: '7 cups' },
        { quantity: 1, unit: 'cup', read: '1 cup' },
        { quantity: 2, unit: 'tsp', read: '2 tsp' },
    ])(
        'a $unit line of $quantity reads "$read" on the row and in its open control’s name',
        ({ quantity, unit, read }) => {
            renderLeaf({ values: valuesWith(withLineKeys([{ ...RICE, quantity, unit }])) });

            const [rice] = rowItems();
            const button = within(rice!).getByRole('button', { name: `Edit ${read} Arborio rice` });

            expect(button.textContent?.replaceAll('\u00A0', ' ')).toContain(read);
        },
    );

    it('D21: a count of one reads in the singular, and the stored name stays plural', () => {
        renderLeaf({
            values: valuesWith(
                withLineKeys([
                    { ...RICE, name: 'onions', quantity: 1, unit: 'large', preparation: 'diced' },
                    { ...RICE, ingredientId: 'ing_2', name: 'onions', quantity: 2, unit: '' },
                ]),
            ),
        });

        const [one, two] = rowItems();

        expect(within(one!).getByRole('button', { name: 'Edit 1 large onion, diced' }).textContent).toBe(
            '1\u00A0large onion\u00A0· , diced',
        );
        expect(within(two!).getByRole('button', { name: 'Edit 2 onions' })).toBeTruthy();
    });

    it('a healthy row is QUIET: no glyph, no status word, no second line', () => {
        renderLeaf({ nutrition: makeIngredientNutrition({ lookup: () => FOUND }) });

        const [row] = rowItems();

        expect(
            within(row!)
                .getAllByRole('button')
                .map((button) => button.getAttribute('aria-label')),
        ).toEqual(['Edit 300 g Arborio rice', 'Actions for Arborio rice']);
        expect(screen.queryByText(en.statusResolved)).toBeNull();
    });
});

describe('RecipeIngredientsFields (web) — every row state (§7.5.1, panels per ingredientStatusExplanation SPECIFY.1)', () => {
    const attention = [
        {
            state: 'UNRESOLVED',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.UNRESOLVED },
            text: en.rowStateChooseMatch,
            panel: en.statusExplainUnresolved,
        },
        {
            state: 'AMBIGUOUS',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.AMBIGUOUS },
            text: en.rowStateChooseMatch,
            panel: en.statusExplainAmbiguous,
        },
        {
            state: 'NEEDS_REVIEW',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.NEEDS_REVIEW },
            text: en.statusNeedsReview,
            panel: en.statusExplainNeedsReview,
        },
        {
            state: 'NOT_FOUND',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.NOT_FOUND, unresolvedReason: 'no_source_has_it' },
            text: en.rowStateNoMatch,
            panel: en.statusExplainNotFound,
        },
        {
            state: 'FAILED',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.FAILED, unresolvedReason: 'sources_errored' },
            text: en.rowStateLookupFailed,
            panel: en.statusExplainFailed,
        },
        {
            state: 'FOOD_REMOVED',
            line: { ...RICE, resolutionStatus: FoodResolutionStatus.FOOD_REMOVED },
            text: en.rowStateFoodRemoved,
            panel: en.statusExplainFoodRemoved,
        },
    ] as const;

    it.each(attention)(
        '$state: an attention line, named for its food, opens the row’s panel; Escape returns focus to it',
        async ({ line, text, panel }) => {
            const user = userEvent.setup();
            renderLeaf({ values: valuesWith(withLineKeys([line])) });

            const trigger = screen.getByRole('button', { name: `${text}: Arborio rice` });

            expect(trigger.textContent).toBe(text);

            await user.click(trigger);
            expect(screen.getByRole('dialog', { name: 'Arborio rice' }).textContent).toContain(panel);

            await user.keyboard('{Escape}');
            expect(document.activeElement).toBe(trigger);
        },
    );

    it.each([
        { state: 'PENDING', status: FoodResolutionStatus.PENDING },
        { state: 'PENDING_VERIFICATION', status: FoodResolutionStatus.PENDING_VERIFICATION },
    ])('$state: says "Looking it up…" in words, never as a control', ({ status }) => {
        renderLeaf({ values: valuesWith(withLineKeys([{ ...RICE, resolutionStatus: status }])) });

        expect(screen.getByText(en.rowStateLookingUp)).toBeTruthy();
        expect(screen.queryByRole('button', { name: new RegExp(en.rowStateLookingUp) })).toBeNull();
    });

    const quiet = [
        {
            state: 'RESOLVED: the nutrition panel per 100 g',
            line: RICE,
            lookup: FOUND,
            title: 'Arborio rice',
            actions: 'Actions for Arborio rice',
            panel: '364',
        },
        {
            state: 'own wording',
            line: { ...RICE, isUserEntered: true, resolutionStatus: undefined },
            lookup: undefined,
            title: 'Arborio rice',
            actions: 'Actions for Arborio rice',
            panel: en.nutritionNoneAvailable,
        },
        {
            state: 'someone else’s private food (a stand-in)',
            line: {
                ingredientId: 'ing_9',
                quantity: 2,
                unit: 'tbsp',
                isUserEntered: false,
                resolutionStatus: FoodResolutionStatus.RESOLVED_UNAVAILABLE,
            },
            lookup: undefined,
            title: standIns.privateFood,
            actions: `Actions for 2 tbsp ${standIns.privateFood}`,
            panel: en.nutritionNoneUnavailable,
        },
        {
            state: 'food not loaded just now (a stand-in)',
            line: {
                ingredientId: 'ing_9',
                quantity: 2,
                unit: 'tbsp',
                isUserEntered: false,
                resolutionStatus: FoodResolutionStatus.FOOD_UNREACHABLE,
            },
            lookup: undefined,
            title: standIns.notLoaded,
            actions: `Actions for 2 tbsp ${standIns.notLoaded}`,
            panel: en.statusExplainFoodUnreachable,
        },
    ] as const;

    it.each(quiet)(
        '$state: quiet; ⋯ Food details opens its panel in a sheet',
        async ({ line, lookup, title, actions, panel }) => {
            const user = userEvent.setup();
            renderLeaf({
                values: valuesWith(withLineKeys([line])),
                ...(lookup === undefined ? {} : { nutrition: makeIngredientNutrition({ lookup: () => lookup }) }),
            });

            expect(screen.queryByRole('button', { name: /: / })).toBeNull();

            await user.click(screen.getByRole('button', { name: actions }));
            await user.click(screen.getByRole('menuitem', { name: en.rowFoodDetails }));

            expect((await screen.findByRole('dialog', { name: title })).textContent).toContain(panel);
        },
    );

    it('a line with no food: "No match found" opens the row’s food search on its own words', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[NO_FOOD]} />);

        await user.click(screen.getByRole('button', { name: `${en.rowStateNoMatch}: Kale` }));

        const field = await screen.findByRole('combobox', { name: 'Ingredient 1 name' });

        expect((field as HTMLInputElement).value).toBe('Kale');
        expect(field.getAttribute('aria-describedby')).toContain('no-food-note');
    });

    it('a FAILED row’s Try again closes the panel and the row says it is looking it up while it runs', async () => {
        const user = userEvent.setup();
        const retry = vi.fn<LookupRetry['retry']>();
        const failed = { ...RICE, resolutionStatus: FoodResolutionStatus.FAILED };
        const { rerender } = render(
            leafElement({ values: valuesWith(withLineKeys([failed])), lookupRetry: makeLookupRetry({ retry }) }),
        );

        await user.click(screen.getByRole('button', { name: `${en.rowStateLookupFailed}: Arborio rice` }));
        await user.click(screen.getByRole('button', { name: 'Try again for Arborio rice' }));

        expect(retry).toHaveBeenCalledWith('ing_1', expect.any(String));
        expect(screen.queryByRole('dialog')).toBeNull();

        rerender(
            leafElement({
                values: valuesWith(withLineKeys([failed])),
                lookupRetry: makeLookupRetry({ retry, retrying: new Set(['ing_1']) }),
            }),
        );

        expect(screen.getByText(en.rowStateLookingUp)).toBeTruthy();
    });

    it('a refused quantity pair says so under the row', () => {
        renderLeaf({
            values: valuesWith(withLineKeys([{ ...RICE, quantity: 2, quantityHigh: 1e8 }])),
            errors: { ingredients: 'ingredientsQuantityInvalid' },
        });

        expect(within(rowItems()[0]!).getByText(en.rowAmountInvalid)).toBeTruthy();
    });
});

describe('RecipeIngredientsFields (web) — the ⋯ (§7.5.1)', () => {
    const THREE = [
        { ...RICE, name: 'Flour', ingredientId: 'a' },
        { ...RICE, name: 'Sugar', ingredientId: 'b' },
        { ...RICE, name: 'Salt', ingredientId: 'c' },
    ];

    it('holds Edit · Food details · Change food · Move up · Move down, then Remove after a divider', async () => {
        const user = userEvent.setup();
        renderLeaf({
            values: valuesWith(withLineKeys(THREE)),
            nutrition: makeIngredientNutrition({ lookup: () => FOUND }),
        });

        const menu = await openMenu(user, 'Sugar');

        expect(itemNames(menu)).toEqual([
            en.rowEdit,
            en.rowFoodDetails,
            en.statusActionChangeFood,
            en.rowMoveUp,
            en.rowMoveDown,
            en.statusActionRemove,
        ]);
    });

    it('Move up moves the line and focus stays on its ⋯', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={THREE} />);

        await openMenu(user, 'Salt');
        await user.click(screen.getByRole('menuitem', { name: en.rowMoveUp }));

        expect(rowItems().map((row) => within(row).getAllByRole('button')[0]?.getAttribute('aria-label'))).toEqual([
            'Edit 300 g Flour',
            'Edit 300 g Salt',
            'Edit 300 g Sugar',
        ]);
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Salt' })),
        );
    });

    it('Remove removes ONLY that line, and focus moves to the next row’s open control', async () => {
        const user = userEvent.setup();
        const dispatched: DraftAction[] = [];
        render(<StatefulLeaf initial={THREE} dispatched={dispatched} />);

        await openMenu(user, 'Flour');
        await user.click(screen.getByRole('menuitem', { name: en.statusActionRemove }));

        expect(dispatched).toEqual([{ kind: 'removeIngredient', key: expect.any(String) }]);
        expect(rowItems()).toHaveLength(2);
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit 300 g Sugar' })),
        );
    });

    // NEW: the 'editor' focus request is its own control, so a Remove that targets the next row's open control cannot
    // land on that row's notice, even while that row's editor is open.
    it('Remove hands focus to the next row’s open control even when that row’s editor is open', async () => {
        layout.container = 'regular';
        const user = userEvent.setup();
        const review: UnkeyedFormIngredient = {
            ...RICE,
            ingredientId: 'r',
            name: 'Sugar',
            resolutionStatus: FoodResolutionStatus.NEEDS_REVIEW,
        };
        render(<StatefulLeaf initial={[{ ...RICE, name: 'Flour' }, review]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Sugar' }));
        await openMenu(user, 'Flour');
        await user.click(screen.getByRole('menuitem', { name: en.statusActionRemove }));

        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit 300 g Sugar' })),
        );
        expect(document.activeElement).not.toBe(screen.getByRole('group', { name: en.statusNeedsReview }));
    });

    it('removing the last row hands focus to the add field', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={THREE} />);

        await openMenu(user, 'Salt');
        await user.click(screen.getByRole('menuitem', { name: en.statusActionRemove }));

        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('combobox', { name: editor.ingredients.addLabel })),
        );
    });
});

/** Opens the rice row's editor sheet (under `locale` when given) and answers its Amount field, emptied. */
async function openRiceAmount(options: { readonly locale?: string; readonly seen?: RecipeFormValues[] } = {}) {
    const user = userEvent.setup();
    const leaf = <StatefulLeaf initial={[RICE]} {...(options.seen === undefined ? {} : { seen: options.seen })} />;

    render(options.locale === undefined ? leaf : <LocaleProvider locale={options.locale}>{leaf}</LocaleProvider>);

    await user.click(screen.getByRole('button', { name: /^Edit 300 g Arborio rice/ }));
    const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });
    const amount = within(sheet).getByRole<HTMLInputElement>('textbox', { name: en.rowAmountLabel });

    await user.clear(amount);

    return { user, sheet, amount };
}

describe('RecipeIngredientsFields (web) — the row editor as a phone sheet (§7.5.2, below 600)', () => {
    it('the open control opens a sheet titled by the food, holding Amount, Unit and Preparation', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[{ ...RICE, preparation: 'rinsed' }]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' }));

        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });

        expect((within(sheet).getByLabelText(en.rowAmountLabel) as HTMLInputElement).value).toBe('300');
        expect((within(sheet).getByRole('combobox', { name: en.rowUnitLabel }) as HTMLInputElement).value).toBe('g');
        expect((within(sheet).getByLabelText(en.rowPrepLabel) as HTMLInputElement).value).toBe('rinsed');
        expect(within(sheet).queryByLabelText(/section|group/i)).toBeNull();
    });

    // REWRITTEN (needs-review jump): the sheet's footer is now a Cancel + Done PAIR in the design system's DialogActions.
    // It proves Cancel comes first and is secondary, Done comes last and is the primary (with the check glyph), and both
    // fill their slot. (It used to prove Done alone and "no Cancel", which the owner has reversed.)
    it('the sheet’s footer is Cancel (secondary) then Done (primary), both filling their slot', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });
        const cancel = within(sheet).getByRole('button', { name: en.rowCancel });
        const done = within(sheet).getByRole('button', { name: en.rowDone });

        expect(cancel.className.split(' ')).toContain('w-full');
        expect(done.className.split(' ')).toContain('w-full');
        expectDesignSystemButton(cancel, 'secondary', null);
        expectDesignSystemButton(done, 'primary', 'check');
        expect(cancel.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('Cancel puts back every field the editor edited, closes the sheet and returns focus to the row', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[{ ...RICE, preparation: 'rinsed' }]} seen={seen} />);
        const before = seen.length;

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });

        await user.clear(within(sheet).getByLabelText(en.rowAmountLabel));
        await user.type(within(sheet).getByLabelText(en.rowAmountLabel), '250');
        await user.clear(within(sheet).getByLabelText(en.rowPrepLabel));
        await user.type(within(sheet).getByLabelText(en.rowNoteLabel), '9 inch');
        await user.click(within(sheet).getByRole('button', { name: en.rowAddRange }));
        await user.type(within(sheet).getByRole('textbox', { name: en.rowAmountHighLabel }), '400');

        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ quantity: 250, quantityHigh: 400, note: '9 inch' });

        await user.click(within(sheet).getByRole('button', { name: en.rowCancel }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(seen.length).toBeGreaterThan(before);
        // JSON, as the discard guard compares (`recipeFormValuesEqual`): the same values in the same key order.
        expect(JSON.stringify(seen.at(-1)?.ingredients)).toBe(
            JSON.stringify(withLineKeys([{ ...RICE, preparation: 'rinsed' }])),
        );
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' }),
            ),
        );

        // The range's view state went back too: reopening shows no second bound.
        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice, rinsed' }));
        expect(screen.queryByRole('textbox', { name: en.rowAmountHighLabel })).toBeNull();
    });

    it('the X, the scrim and Escape are still Done: they keep the edits', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[RICE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });

        await user.type(within(sheet).getByLabelText(en.rowPrepLabel), 'rinsed');
        await user.click(within(sheet).getByRole('button', { name: 'Close Arborio rice' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ preparation: 'rinsed' });
    });

    it('edits reach the draft, and Done closes the sheet and returns focus to the row', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[RICE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });

        await user.clear(within(sheet).getByLabelText(en.rowAmountLabel));
        await user.type(within(sheet).getByLabelText(en.rowAmountLabel), '250');
        await user.type(within(sheet).getByLabelText(en.rowPrepLabel), 'rinsed');

        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ quantity: 250, preparation: 'rinsed' });

        await user.click(within(sheet).getByRole('button', { name: en.rowDone }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(
                screen.getByRole('button', { name: 'Edit 250 g Arborio rice, rinsed' }),
            ),
        );
    });

    /** 2026-10-09 review, High 3: a number input sanitised "1/2" to nothing, so no amount was stored. */
    it.each([
        { typed: '1/2', quantity: 0.5, shown: '1/2' },
        { typed: '½', quantity: 0.5, shown: '½' },
        // A plain number is shown back in the region's form on blur (R2-KTD11): "1,5" is 1.5 where the region writes a dot.
        { typed: '1,5', quantity: 1.5, shown: '1.5' },
        { typed: '1 1/2', quantity: 1.5, shown: '1 1/2' },
    ])(
        'the amount reads "$typed" as $quantity, and after it loses focus shows "$shown"',
        async ({ typed, quantity, shown }) => {
            const seen: RecipeFormValues[] = [];
            const { user, sheet, amount } = await openRiceAmount({ seen });

            await user.type(amount, typed);
            await user.click(within(sheet).getByLabelText(en.rowPrepLabel));

            expect(seen.at(-1)?.ingredients[0]?.quantity).toBe(quantity);
            expect(amount.value).toBe(shown);
            expect(amount.getAttribute('aria-invalid')).toBeNull();
        },
    );

    it('under en-DE, a "." typed on a keyboard with no comma reads as the decimal (K2), and the field shows the comma', async () => {
        const seen: RecipeFormValues[] = [];
        const { user, sheet, amount } = await openRiceAmount({ locale: 'en-DE', seen });

        await user.type(amount, '1.5');

        expect(seen.at(-1)?.ingredients[0]?.quantity).toBe(1.5);

        await user.click(within(sheet).getByLabelText(en.rowPrepLabel));

        expect(amount.value).toBe('1,5');
    });

    it('a refused plain number is NOT cleared on blur: it stays as typed and marked, so the cook sees what is wrong', async () => {
        const { user, sheet, amount } = await openRiceAmount();

        await user.type(amount, '1.234,5');
        await user.click(within(sheet).getByLabelText(en.rowPrepLabel));

        expect(amount.value).toBe('1.234,5');
        expect(amount.getAttribute('aria-invalid')).toBe('true');
    });

    it('Done does not close the editor while the amount cannot be read: focus goes to the marked field (designer 2026-12-11)', async () => {
        const seen: RecipeFormValues[] = [];
        const { user, sheet, amount } = await openRiceAmount({ locale: 'en-DE', seen });

        // The US form under en-DE: "1,234" reads as 1.234 on the way, and the finished "1,234.5" is refused.
        await user.type(amount, '1,234.5');
        await user.click(within(sheet).getByRole('button', { name: en.rowDone }));

        expect(screen.getByRole('dialog', { name: 'Arborio rice' })).toBeTruthy();
        await vi.waitFor(() => {
            expect(document.activeElement).toBe(amount);
        });
        expect(amount.getAttribute('aria-invalid')).toBe('true');
        expect(within(sheet).getByRole('textbox', { name: en.rowAmountLabel, description: en.rowAmountInvalid })).toBe(
            amount,
        );
        // Done stays enabled: a greyed button would hide the reason.
        expect(within(sheet).getByRole<HTMLButtonElement>('button', { name: en.rowDone }).disabled).toBe(false);
    });

    // 003A U12-C1: with a scroll host, a refused Done names the marked field to it, as a refused Publish does.
    it('Done on an amount it cannot read names the Amount field to the scroll host', async () => {
        const field = vi.fn<(id: string) => boolean>(() => true);
        host.field = field;
        const { user, sheet, amount } = await openRiceAmount();

        await user.type(amount, '1.2.3');
        await user.click(within(sheet).getByRole('button', { name: en.rowDone }));

        expect(field).toHaveBeenCalledExactlyOnceWith(amount.id);
        expect(screen.getByRole('dialog', { name: 'Arborio rice' })).toBeTruthy();
    });

    it('Done names the upper bound when only it cannot be read', async () => {
        const field = vi.fn<(id: string) => boolean>(() => true);
        host.field = field;
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[{ ...RICE, quantityHigh: 400 }]} />);
        await user.click(screen.getByRole('button', { name: /^Edit 300.400 g Arborio rice/ }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });
        const high = within(sheet).getByRole<HTMLInputElement>('textbox', { name: en.rowAmountHighLabel });

        await user.clear(high);
        await user.type(high, '3 ish');
        await user.click(within(sheet).getByRole('button', { name: en.rowDone }));

        expect(field).toHaveBeenCalledExactlyOnceWith(high.id);
    });

    it('an amount it cannot read stays in the field, marked invalid and described by its note', async () => {
        const seen: RecipeFormValues[] = [];
        const { user, sheet, amount } = await openRiceAmount({ seen });

        await user.type(amount, 'a few');
        await user.click(within(sheet).getByLabelText(en.rowPrepLabel));

        expect(amount.value).toBe('a few');
        expect(amount.getAttribute('aria-invalid')).toBe('true');
        const described = (amount.getAttribute('aria-describedby') ?? '')
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent);

        expect(described).toContain(en.rowAmountInvalid);
        // Cleared on the way: the draft states no amount while the field is empty (`NaN`, R40), then keeps it absent.
        expect(seen.at(-1)?.ingredients[0]?.quantity).toBeNaN();
    });

    it('+ Add a range reveals "to" and a second field; Remove range clears it', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[RICE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const sheet = screen.getByRole('dialog', { name: 'Arborio rice' });

        expect(within(sheet).queryByRole('textbox', { name: en.rowAmountHighLabel })).toBeNull();
        await user.click(within(sheet).getByRole('button', { name: en.rowAddRange }));
        await user.type(within(sheet).getByRole('textbox', { name: en.rowAmountHighLabel }), '400');

        expect(seen.at(-1)?.ingredients[0]?.quantityHigh).toBe(400);

        await user.click(within(sheet).getByRole('button', { name: en.rowRemoveRange }));

        expect(seen.at(-1)?.ingredients[0]).not.toHaveProperty('quantityHigh');
        expect(within(sheet).queryByRole('textbox', { name: en.rowAmountHighLabel })).toBeNull();
    });

    it('the Unit field suggests known units as the cook types, and keeps whatever they write', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[{ ...RICE, unit: '' }]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 Arborio rice' }));
        const unit = within(screen.getByRole('dialog', { name: 'Arborio rice' })).getByRole('combobox', {
            name: en.rowUnitLabel,
        });

        await user.type(unit, 'tabl');
        await user.click(await screen.findByRole('option', { name: 'tablespoon' }));

        expect(seen.at(-1)?.ingredients[0]?.unit).toBe('tablespoon');

        await user.clear(unit);
        await user.type(unit, 'handful');

        expect(seen.at(-1)?.ingredients[0]?.unit).toBe('handful');
    });

    it('Change closes the editor and opens the row’s food search', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.rowChange }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(screen.getByRole('combobox', { name: 'Ingredient 1 name' })).toBeTruthy();
    });

    it('Food details opens the food’s panel inside the editor', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} nutrition={makeIngredientNutrition({ lookup: () => FOUND })} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const sheet = screen.getByRole('dialog');
        const disclosure = within(sheet).getByRole('button', { name: en.rowFoodDetails });

        expect(within(sheet).getByText('Arborio rice · 364 cal per 100 g')).toBeTruthy();
        expect(disclosure.getAttribute('aria-expanded')).toBe('false');

        await user.click(disclosure);

        expect(disclosure.getAttribute('aria-expanded')).toBe('true');
        expect(within(sheet).getAllByText(/364/u).length).toBeGreaterThan(1);
    });
});

describe('RecipeIngredientsFields (web) — the row editor inline (§7.5.2, from 600)', () => {
    beforeEach(() => {
        layout.container = 'regular';
    });

    it('opens under its row, in the same list item, and the open control says it is expanded', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, { ...RICE, ingredientId: 'b', name: 'Salt' }]} />);

        const open = screen.getByRole('button', { name: 'Edit 300 g Arborio rice' });

        expect(open.getAttribute('aria-expanded')).toBe('false');
        await user.click(open);

        expect(open.getAttribute('aria-expanded')).toBe('true');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(within(rowItems()[0]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('one editor at a time: opening another closes the first', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, { ...RICE, ingredientId: 'b', name: 'Salt' }]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));

        expect(screen.getAllByLabelText(en.rowAmountLabel)).toHaveLength(1);
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('Escape closes it and focus returns to the row', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.click(screen.getByLabelText(en.rowPrepLabel));
        await user.keyboard('{Escape}');

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' })),
        );
    });

    it('Escape in the Unit list closes the list first, and only the next Escape closes the editor', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[{ ...RICE, unit: '' }]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 Arborio rice' }));
        await user.type(screen.getByRole('combobox', { name: en.rowUnitLabel }), 'tabl');
        await screen.findByRole('option', { name: 'tablespoon' });

        await user.keyboard('{Escape}');
        expect(screen.queryByRole('option', { name: 'tablespoon' })).toBeNull();
        expect(screen.getByLabelText(en.rowAmountLabel)).toBeTruthy();

        await user.keyboard('{Escape}');
        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
    });

    // REWRITTEN (needs-review jump): Done was a secondary button; it is now the PRIMARY, last in a Cancel + Done pair.
    it('Cancel (secondary) comes first and Done (primary, check) last, and Done closes it keeping the edits', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[RICE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        const cancel = screen.getByRole('button', { name: en.rowCancel });
        const done = screen.getByRole('button', { name: en.rowDone });

        expectDesignSystemButton(cancel, 'secondary', null);
        expectDesignSystemButton(done, 'primary', 'check');
        expect(cancel.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        await user.type(screen.getByLabelText(en.rowPrepLabel), 'rinsed');
        await user.click(done);

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ preparation: 'rinsed' });
    });

    it('Cancel discards the edits, closes it and returns focus to the row; Escape does not discard', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[RICE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.type(screen.getByLabelText(en.rowPrepLabel), 'rinsed');
        await user.click(screen.getByRole('button', { name: en.rowCancel }));

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
        expect(JSON.stringify(seen.at(-1)?.ingredients)).toBe(JSON.stringify(withLineKeys([RICE])));
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' })),
        );

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.type(screen.getByLabelText(en.rowPrepLabel), 'sifted');
        await user.keyboard('{Escape}');

        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ preparation: 'sifted' });
    });

    it('Cancel after Change keeps the new food: Change drops the restore point', async () => {
        const user = userEvent.setup();
        const dispatched: DraftAction[] = [];
        render(<StatefulLeaf initial={[RICE]} dispatched={dispatched} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));
        await user.click(screen.getByRole('button', { name: en.rowChange }));

        expect(screen.queryByRole('button', { name: en.rowCancel })).toBeNull();
        expect(dispatched.filter((action) => action.kind === 'restoreIngredientFields')).toEqual([]);
    });
});

describe('RecipeIngredientsFields (web) — arriving at a row from a link', () => {
    const NEEDS_REVIEW: UnkeyedFormIngredient = { ...RICE, resolutionStatus: FoodResolutionStatus.NEEDS_REVIEW };
    const SALT: UnkeyedFormIngredient = { ...RICE, ingredientId: 'b', name: 'Salt' };
    const KEY_OF_SECOND = withLineKeys([RICE, SALT])[1]!.key;

    it('below 600 the arrival opens the sheet of the addressed row', () => {
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        expect(screen.getByRole('dialog', { name: 'Salt' })).toBeTruthy();
    });

    it('from 600 the arrival opens that row’s inline editor and no other', () => {
        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        expect(screen.getAllByLabelText(en.rowAmountLabel)).toHaveLength(1);
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Edit 300 g Salt' }).getAttribute('aria-expanded')).toBe('true');
    });

    it('focus lands on the arrival row’s open control, never in a text field', async () => {
        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit 300 g Salt' })),
        );
    });

    // NEW (needs-review jump, designer): a needs-review arrival hands focus to the editor's notice group, so a screen reader
    // reads what is wrong first and no text field takes the keyboard. Before this, focus stayed on the row's open control.
    it('focus lands on a needs-review arrival’s notice group, never in a text field', async () => {
        layout.container = 'regular';
        const key = withLineKeys([NEEDS_REVIEW])[0]!.key;
        render(<StatefulLeaf initial={[NEEDS_REVIEW]} initialLine={key} />);

        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('group', { name: en.statusNeedsReview })),
        );
    });

    it('Done on a needs-review arrival returns focus to the row’s open control', async () => {
        layout.container = 'regular';
        const user = userEvent.setup();
        const key = withLineKeys([NEEDS_REVIEW])[0]!.key;
        render(<StatefulLeaf initial={[NEEDS_REVIEW]} initialLine={key} />);
        await user.click(screen.getByRole('button', { name: en.rowDone }));

        await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Edit / })));
    });

    it('Cancel on a needs-review arrival returns focus to the row’s open control', async () => {
        layout.container = 'regular';
        const user = userEvent.setup();
        const key = withLineKeys([NEEDS_REVIEW])[0]!.key;
        render(<StatefulLeaf initial={[NEEDS_REVIEW]} initialLine={key} />);
        await user.click(screen.getByRole('button', { name: en.rowCancel }));

        await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Edit / })));
    });

    /**
     * The container class is read after the first layout, so the page's own jump on mount runs while the editor is still
     * a sheet: the row it scrolls to is one line tall. The inline editor then mounts and the row grows by hundreds of
     * pixels, which the one scroll never saw (Done and Cancel under the action bar at 200% text). The field group asks
     * for the row's start again once the editor is inline, so the scroll is computed over the row as it ends up.
     */
    it('asks the host for the row’s start again once the container is measured and the inline editor has mounted, and not while it is a sheet', () => {
        layout.widthPx = 0;
        const start = vi.fn<(id: string) => boolean>(() => true);
        host.start = start;
        const view = render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        expect(start).not.toHaveBeenCalled();

        // The first measurement arrives: a regular container.
        layout.widthPx = undefined;
        layout.container = 'regular';
        view.rerender(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        expect(start).toHaveBeenCalledExactlyOnceWith(ingredientRowId(KEY_OF_SECOND));
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('does not ask for a start of its own when no row was named', () => {
        const start = vi.fn<(id: string) => boolean>(() => true);
        host.start = start;
        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        expect(start).not.toHaveBeenCalled();
    });

    it('opens nothing without an arrival', () => {
        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
    });

    it('opens nothing for an address no line holds', () => {
        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={seedLineKey(9, 9)} />);

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();
    });

    it('closing the arrival’s editor does not reopen it, and the next row opens normally', async () => {
        const user = userEvent.setup();

        layout.container = 'regular';
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);
        await user.click(screen.getByRole('button', { name: en.rowDone }));

        expect(screen.queryByLabelText(en.rowAmountLabel)).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }));

        expect(screen.getAllByLabelText(en.rowAmountLabel)).toHaveLength(1);
        expect(within(rowItems()[0]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('a needs-review line’s editor opens with the notice (heading, explanation) and the cook’s original line', () => {
        layout.container = 'regular';
        const key = withLineKeys([NEEDS_REVIEW])[0]!.key;

        render(
            <StatefulLeaf
                initial={[NEEDS_REVIEW]}
                initialLine={key}
                originalLines={new Map([[key, '1 1/2 cups sifted flour, or more']])}
            />,
        );

        const notice = screen.getByRole('group', { name: en.statusNeedsReview });

        expect(within(notice).getByText(en.statusNeedsReview)).toBeTruthy();
        expect(within(notice).getByText(en.statusExplainNeedsReview)).toBeTruthy();
        expect(within(notice).getByText(en.rowYouWroteLabel)).toBeTruthy();
        expect(within(notice).getByText('1 1/2 cups sifted flour, or more')).toBeTruthy();
        // The arrival focus target is the notice, never a text field.
        expect(notice.getAttribute('tabindex')).toBe('-1');
    });

    it('Change on a needs-review line says what the cook wrote above the food search, and Change is the secondary action', async () => {
        layout.container = 'regular';
        const user = userEvent.setup();
        const key = withLineKeys([NEEDS_REVIEW])[0]!.key;

        render(
            <StatefulLeaf
                initial={[NEEDS_REVIEW]}
                initialLine={key}
                originalLines={new Map([[key, '2 cups flour']])}
            />,
        );

        expectDesignSystemButton(screen.getByRole('button', { name: en.rowChange }), 'secondary', null);
        await user.click(screen.getByRole('button', { name: en.rowChange }));

        expect(screen.getByText('You wrote: “2 cups flour”')).toBeTruthy();
        expect(screen.queryByText(en.statusExplainNeedsReview)).toBeNull();
    });

    it('shows no original line when the server sent none, and no notice for a line that is not under review', () => {
        layout.container = 'regular';
        const reviewKey = withLineKeys([NEEDS_REVIEW])[0]!.key;

        const { unmount } = render(<StatefulLeaf initial={[NEEDS_REVIEW]} initialLine={reviewKey} />);

        expect(screen.getByRole('group', { name: en.statusNeedsReview })).toBeTruthy();
        expect(screen.queryByText(en.rowYouWroteLabel)).toBeNull();
        unmount();

        render(
            <StatefulLeaf
                initial={[RICE]}
                initialLine={reviewKey}
                originalLines={new Map([[reviewKey, 'a stale original']])}
            />,
        );

        expect(screen.queryByRole('group', { name: en.statusNeedsReview })).toBeNull();
        expect(screen.queryByText('a stale original')).toBeNull();
    });
});

describe('RecipeIngredientsFields (web) — groups (§7.5.5)', () => {
    const GROUPED: UnkeyedFormIngredient[] = [
        { ...RICE, ingredientId: 'a', name: 'Salt' },
        { ...RICE, ingredientId: 'b', name: 'Oil', groupLabel: 'Sauce' },
        { ...RICE, ingredientId: 'c', name: 'Garlic', groupLabel: 'Sauce' },
    ];

    it('an ungrouped recipe shows no group chrome beyond "+ Add a group"', () => {
        renderLeaf();

        expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
        expect(screen.getByRole('button', { name: en.groupAdd })).toBeTruthy();
    });

    it('a group is an H3 with its own ⋯ and its own list, named by its heading', async () => {
        const user = userEvent.setup();
        renderLeaf({ values: valuesWith(withLineKeys(GROUPED)) });

        expect(screen.getByRole('heading', { level: 3, name: 'Sauce' })).toBeTruthy();
        expect(rowItems(screen.getByRole('list', { name: 'Sauce' }))).toHaveLength(2);
        expect(rowItems()).toHaveLength(1);

        await user.click(screen.getByRole('button', { name: 'Actions for Sauce' }));

        expect(itemNames(screen.getByRole('menu'))).toEqual([en.groupRename, en.groupAddIngredient, en.groupRemove]);
    });

    it('the add field sits under the last group, named for it; the other group offers to take it', () => {
        renderLeaf({ values: valuesWith(withLineKeys(GROUPED)) });

        expect(screen.getByRole('combobox', { name: 'Add to Sauce' })).toBeTruthy();
        expect(screen.getByRole('button', { name: editor.ingredients.addLabel })).toBeTruthy();
    });

    it('Rename group renames every line of it', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={GROUPED} />);

        await user.click(screen.getByRole('button', { name: 'Actions for Sauce' }));
        await user.click(screen.getByRole('menuitem', { name: en.groupRename }));

        const name = await screen.findByRole('textbox', { name: en.groupNameLabel });

        await vi.waitFor(() => expect(document.activeElement).toBe(name));
        await user.clear(name);
        await user.type(name, 'Dressing{Enter}');

        expect(screen.getByRole('heading', { level: 3, name: 'Dressing' })).toBeTruthy();
        expect(rowItems(screen.getByRole('list', { name: 'Dressing' }))).toHaveLength(2);
    });

    it('Remove group keeps its ingredients', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={GROUPED} />);

        await user.click(screen.getByRole('button', { name: 'Actions for Sauce' }));
        await user.click(screen.getByRole('menuitem', { name: en.groupRemove }));

        expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
        expect(rowItems()).toHaveLength(3);
    });

    it('+ Add a group asks for a name, and the new group holds the add field', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} />);

        await user.click(screen.getByRole('button', { name: en.groupAdd }));
        const name = await screen.findByRole('textbox', { name: en.groupNameLabel });

        await vi.waitFor(() => expect(document.activeElement).toBe(name));
        await user.type(name, 'Garnish');
        await user.click(screen.getByRole('button', { name: en.groupNameSave }));

        expect(screen.getByRole('heading', { level: 3, name: 'Garnish' })).toBeTruthy();
        await vi.waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Add to Garnish' })),
        );
    });

    it('the heading id of an empty group holds no space', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE]} />);

        await user.click(screen.getByRole('button', { name: en.groupAdd }));
        await user.type(await screen.findByRole('textbox', { name: en.groupNameLabel }), 'Quince filling');
        await user.click(screen.getByRole('button', { name: en.groupNameSave }));

        expect(screen.getByRole('heading', { level: 3, name: 'Quince filling' }).id).toBe('empty-group-0-heading');
    });

    it('cancelling the name returns focus to + Add a group', async () => {
        const user = userEvent.setup();
        renderLeaf();

        await user.click(screen.getByRole('button', { name: en.groupAdd }));
        await user.click(await screen.findByRole('button', { name: en.groupNameCancel }));

        await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: en.groupAdd })));
    });

    it('⋯ Move to group… lists the groups and No group, and a choice moves the line', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={GROUPED} />);

        await openMenu(user, 'Salt');
        await user.click(screen.getByRole('menuitem', { name: en.rowMoveToGroup }));

        const sheet = await screen.findByRole('dialog', { name: en.moveToGroupTitle });
        const choices = within(sheet)
            .getAllByRole('button')
            .filter((button) => button.textContent !== '');

        expect(choices.map((choice) => [choice.textContent, choice.getAttribute('aria-current')])).toEqual([
            ['Sauce', null],
            [en.moveToGroupNone, 'true'],
        ]);

        await user.click(within(sheet).getByRole('button', { name: 'Sauce' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(rowItems(screen.getByRole('list', { name: 'Sauce' }))).toHaveLength(3);
    });
});

describe('RecipeIngredientsFields (web) — the running total (§7.5.6)', () => {
    it('reads the total from the same read as the panels: calories per serving and how many counted', () => {
        renderLeaf({ nutrition: makeIngredientNutrition({ lookup: () => FOUND }) });

        expect(screen.getByText(/cal per serving · 1 of 1 counted/u)).toBeTruthy();
    });

    it('⛔ with no line counted it never says "0 cal"', () => {
        renderLeaf({ nutrition: makeIngredientNutrition({ lookup: () => ({ state: 'absent' }) }) });

        expect(screen.getByText(en.nutritionEmpty)).toBeTruthy();
        expect(screen.queryByText(/\b0 cal/u)).toBeNull();
    });

    it('LOADING is skeleton text a screen reader hears as loading, with no figure', () => {
        renderLeaf({ nutrition: makeIngredientNutrition({ read: 'loading' }) });

        const status = screen.getAllByRole('status').find((region) => region.textContent === en.nutritionLoading);

        expect(status).toBeDefined();
        expect(status?.querySelector('[aria-hidden="true"]')?.className).toContain('motion-safe:animate-pulse');
        expect(screen.queryByText(/cal per serving/u)).toBeNull();
    });

    it('FAILED says so and offers Try again, which reads again', async () => {
        const user = userEvent.setup();
        const retry = vi.fn();
        renderLeaf({ nutrition: makeIngredientNutrition({ read: 'failed', retry }) });

        expect(screen.getByText(en.nutritionLoadFailed, { selector: 'p' })).toBeTruthy();
        await user.click(screen.getByRole('button', { name: en.statusActionRetry }));

        expect(retry).toHaveBeenCalledTimes(1);
    });
});

describe('RecipeIngredientsFields (web) — ⛔ no control can create an unresolved row (U28)', () => {
    it('survives pressing every button and typing into every field, the row editor’s included', async () => {
        layout.container = 'regular';
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        const initial: UnkeyedFormIngredient[] = [
            { ...RICE, name: 'Flour', groupLabel: 'Dry' },
            { ...RICE, ingredientId: 'ing_2', name: 'Water', quantity: 1, unit: 'cup' },
        ];
        render(<StatefulLeaf initial={initial} seen={seen} />);

        const invariant = (step: string): void => {
            const values = seen.at(-1);
            const unresolved = (values?.ingredients ?? []).filter(
                (line: RecipeFormIngredient) => line.ingredientId === null || line.ingredientId === '',
            );

            expect(`${step}: ${unresolved.length}`).toBe(`${step}: 0`);
        };

        // Open each row's editor so its fields are part of the surface swept.
        for (const open of screen.getAllByRole('button', { name: /^Edit / })) {
            await user.click(open);

            for (const input of screen.getAllByRole('textbox')) {
                await user.click(input);
                await user.paste('7');
                invariant(`typing into ${input.getAttribute('aria-label') ?? input.id}`);
            }
        }

        for (const button of screen.getAllByRole('button')) {
            if (!button.isConnected) {
                continue;
            }

            await user.click(button);
            invariant(`pressing ${button.getAttribute('aria-label') ?? button.textContent ?? ''}`);
            await user.keyboard('{Escape}');
        }

        for (const values of seen) {
            expect(values.ingredients.length).toBeLessThanOrEqual(initial.length);
        }

        expect(seen.length).toBeGreaterThan(0);
    });
});

describe('RecipeIngredientsFields (web) — pasted lines (build spec §7.5.1 "Reading", §7.5.4)', () => {
    /**
     * REWRITTEN for plan 2026-10-15-011 (UX spec there): the pasted lines moved out of the section's list into a list of
     * their own ("Lines not added yet"), under ONE progress block, and each row now says what its line is doing.
     */
    const PASTE: IngredientsPasteView = {
        reading: [
            { key: 'j:0', lineIndex: 0, sourceLine: '2 cups flour', state: 'reading' },
            { key: 'j:1', lineIndex: 1, sourceLine: '1 tsp salt', state: 'lookupFailed' },
        ],
        progress: {
            done: 0,
            count: 2,
            status: { kind: 'needsYou', count: 1 },
            retryCount: 0,
            restCount: 0,
        },
        onRetryLookup: noop,
        onRetryParse: noop,
        onAddAsWritten: noop,
        onAddRestAsWritten: noop,
        focusSignal: 0,
        retryFailed: false,
        focusRow: undefined,
        onRowFocusHandled: noop,
        announcement: undefined,
        onOpen: undefined,
    };
    const pastedList = (): HTMLElement => screen.getByRole('list', { name: en.pasteReadingListLabel });

    it('each line not in the recipe yet is an item of its own list, with its own text and its state', () => {
        renderLeaf({ values: valuesWith([]), paste: PASTE });

        expect(rowItems(pastedList()).map((row) => row.textContent)).toEqual([
            '2 cups flour' + en.rowStateReading,
            '1 tsp salt' + en.rowStateLookupFailed + en.statusActionRetry,
        ]);
        expect(screen.queryByText(en.noIngredients)).toBeNull();
    });

    it('a line waiting for a connection says it finishes once the device is back online (finding 11)', () => {
        renderLeaf({
            values: valuesWith([]),
            paste: { ...PASTE, reading: [{ key: 'j:0', lineIndex: 0, sourceLine: '2 cups flour', state: 'waiting' }] },
        });

        expect(rowItems(pastedList()).map((row) => row.textContent)).toEqual([
            '2 cups flour' + en.rowStateWaitingForConnection,
        ]);
    });

    it('pasted lines follow the list’s own rows, under the one progress block', () => {
        renderLeaf({ paste: PASTE });

        const block = screen.getByText('Added 0 of 2 lines');

        expect(rowItems()).toHaveLength(1);
        expect(ingredientList().compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(block.compareDocumentPosition(pastedList()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getByText('1 line needs you')).toBeTruthy();
    });

    it('⛔ puts the focus request on the matching waiting row, and says a refused Try again in the block', () => {
        const onRowFocusHandled = vi.fn();
        renderLeaf({
            values: valuesWith([]),
            paste: {
                ...PASTE,
                reading: [
                    { key: 'j:0', lineIndex: 0, sourceLine: '2 cups flour', state: 'stalled' },
                    { key: 'j:1', lineIndex: 1, sourceLine: '1 tsp salt', state: 'stalled' },
                ],
                focusRow: 1,
                onRowFocusHandled,
                retryFailed: true,
            },
        });

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add as written: 1 tsp salt' }));
        expect(onRowFocusHandled).toHaveBeenCalled();
        expect(screen.getByText(en.pasteRetryFailed)).toBeTruthy();
    });

    it('a line whose lookup failed offers Try again, named for its line', async () => {
        const user = userEvent.setup();
        const onRetryLookup = vi.fn();
        renderLeaf({ values: valuesWith([]), paste: { ...PASTE, onRetryLookup } });

        await user.click(screen.getByRole('button', { name: 'Try again for 1 tsp salt' }));

        expect(onRetryLookup).toHaveBeenCalledTimes(1);
    });

    it('a stalled line offers Add as written, and the block offers the rest and a job-wide Try again', async () => {
        const user = userEvent.setup();
        const onAddAsWritten = vi.fn();
        const onAddRestAsWritten = vi.fn();
        const onRetryParse = vi.fn();
        renderLeaf({
            values: valuesWith([]),
            paste: {
                ...PASTE,
                reading: [
                    { key: 'j:0', lineIndex: 0, sourceLine: '2 cups flour', state: 'stalled' },
                    { key: 'j:1', lineIndex: 1, sourceLine: '1 tsp salt', state: 'retryable' },
                ],
                progress: { done: 0, count: 2, status: { kind: 'needsYou', count: 1 }, retryCount: 1, restCount: 2 },
                onAddAsWritten,
                onAddRestAsWritten,
                onRetryParse,
            },
        });

        await user.click(screen.getByRole('button', { name: 'Add as written: 2 cups flour' }));
        await user.click(screen.getByRole('button', { name: 'Add the rest as written: 2 lines' }));
        await user.click(screen.getByRole('button', { name: 'Try again for 1 line' }));

        expect(onAddAsWritten).toHaveBeenCalledWith(0);
        expect(onAddRestAsWritten).toHaveBeenCalledTimes(1);
        expect(onRetryParse).toHaveBeenCalledTimes(1);
    });

    it('says a paste milestone politely, in a region of its own', () => {
        renderLeaf({
            paste: { ...PASTE, announcement: { milestone: 'started', count: 2, occurrence: 1 } },
        });

        expect(screen.getAllByRole('status').some((region) => region.textContent === 'Reading 2 pasted lines.')).toBe(
            true,
        );
    });

    it('the empty section offers Paste a list beside the add field; a section with lines does not', async () => {
        const user = userEvent.setup();
        const onOpen = vi.fn();
        const { rerender } = render(leafElement({ values: valuesWith([]), paste: { ...PASTE, reading: [], onOpen } }));

        await user.click(screen.getByRole('button', { name: editor.ingredients.pasteList }));
        expect(onOpen).toHaveBeenCalledTimes(1);

        rerender(leafElement({ paste: { ...PASTE, reading: [], onOpen } }));
        expect(screen.queryByRole('button', { name: editor.ingredients.pasteList })).toBeNull();
    });

    // P4 (build spec §7.5.4): "In the empty section it is a secondary button beside the add field." Below a 600 container
    // it goes UNDER the field instead (§7.12, translate the job, not the layout), so the field keeps its width at 320.
    describe('P4 — where Paste a list sits in the empty section', () => {
        const pasteButton = (): HTMLElement => screen.getByRole('button', { name: editor.ingredients.pasteList });
        const addField = (): HTMLElement => screen.getByRole('combobox', { name: editor.ingredients.addLabel });
        /** The row the input sits in: the input's wrapper's parent. */
        const fieldRow = (): HTMLElement | null => addField().parentElement?.parentElement ?? null;

        it('comes AFTER the add field in reading order, at every width', () => {
            for (const container of ['narrow', 'regular'] as const) {
                layout.container = container;
                const { unmount } = render(
                    leafElement({ values: valuesWith([]), paste: { ...PASTE, reading: [], onOpen: noop } }),
                );

                expect(
                    addField().compareDocumentPosition(pasteButton()) & Node.DOCUMENT_POSITION_FOLLOWING,
                ).toBeTruthy();
                unmount();
            }
        });

        it('from 600 sits in the add field’s own row, beside the input', () => {
            layout.container = 'regular';
            render(leafElement({ values: valuesWith([]), paste: { ...PASTE, reading: [], onOpen: noop } }));

            expect(fieldRow()?.contains(pasteButton())).toBe(true);
        });

        it('below 600 sits under the field, so the field keeps its width', () => {
            layout.container = 'narrow';
            render(leafElement({ values: valuesWith([]), paste: { ...PASTE, reading: [], onOpen: noop } }));

            expect(fieldRow()?.contains(pasteButton())).toBe(false);
        });
    });

    it('⛔ the paste gate is unchanged: a new, empty group does not hide Paste a list', async () => {
        const user = userEvent.setup();
        renderLeaf({ values: valuesWith([]), paste: { ...PASTE, reading: [], onOpen: noop } });

        await user.click(screen.getByRole('button', { name: en.groupAdd }));
        await user.type(await screen.findByRole('textbox', { name: en.groupNameLabel }), 'Sauce{Enter}');

        await act(async () => Promise.resolve());
        expect(screen.getByRole('button', { name: editor.ingredients.pasteList })).toBeTruthy();
    });
});

describe('RecipeIngredientsFields (web) — the cook’s own words and the note (design answers 2026-11-08)', () => {
    const SAUSAGE: UnkeyedFormIngredient = { ...RICE, displayText: 'sweet Italian sausage' };

    it('a row with displayText reads the cook’s words, and a quiet second line says "Counted as {food}"', () => {
        render(<StatefulLeaf initial={[SAUSAGE]} />);

        const row = rowItems()[0] as HTMLElement;

        expect(within(row).getByRole('button', { name: 'Edit 300 g sweet Italian sausage' })).toBeTruthy();
        expect(within(row).getByText('Counted as Arborio rice')).toBeTruthy();
    });

    it('⛔ "Counted as" describes the open control and is not part of its name', () => {
        render(<StatefulLeaf initial={[SAUSAGE]} />);

        const open = screen.getByRole('button', { name: 'Edit 300 g sweet Italian sausage' });
        const described = open.getAttribute('aria-describedby');

        expect(described).not.toBeNull();
        expect(document.getElementById(described ?? '')?.textContent).toBe('Counted as Arborio rice');
    });

    it('a row with displayText NULL shows the food’s name and no "Counted as" line', () => {
        render(<StatefulLeaf initial={[RICE]} />);

        expect(screen.queryByText(/Counted as/u)).toBeNull();
        expect(
            screen.getByRole('button', { name: 'Edit 300 g Arborio rice' }).getAttribute('aria-describedby'),
        ).toBeNull();
    });

    it('an attention line takes the second line’s place', () => {
        render(<StatefulLeaf initial={[{ ...SAUSAGE, resolutionStatus: FoodResolutionStatus.AMBIGUOUS }]} />);

        expect(screen.queryByText(/Counted as/u)).toBeNull();
        expect(screen.getByText(en.rowStateChooseMatch)).toBeTruthy();
    });

    it('the note leads the muted tail, then the preparation, joined by the middle dot', () => {
        render(<StatefulLeaf initial={[{ ...RICE, note: '9 inch', preparation: 'rinsed' }]} />);

        const open = screen.getByRole('button', { name: /^Edit 300 g Arborio rice, 9\s+inch, rinsed$/u });
        const text = open.textContent ?? '';

        expect(text.indexOf('9\u00A0inch')).toBeGreaterThan(text.indexOf('Arborio rice'));
        expect(text.indexOf('rinsed')).toBeGreaterThan(text.indexOf('9\u00A0inch'));
        expect(text).not.toContain('(');
    });

    it('the row editor offers "Counted as", then "Name on the recipe" and "Note" before Preparation', async () => {
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[{ ...SAUSAGE, note: '9 inch' }]} />);

        await user.click(screen.getByRole('button', { name: /^Edit 300 g sweet Italian sausage/u }));
        const sheet = screen.getByRole('dialog', { name: 'sweet Italian sausage' });
        const name = within(sheet).getByLabelText(en.rowDisplayTextLabel) as HTMLInputElement;
        const note = within(sheet).getByLabelText(en.rowNoteLabel) as HTMLInputElement;
        const prep = within(sheet).getByLabelText(en.rowPrepLabel);
        const follows = (a: Element, b: Element): boolean =>
            Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

        expect(name.value).toBe('sweet Italian sausage');
        expect(name.placeholder).toBe('Arborio rice');
        expect(note.value).toBe('9 inch');
        expect(note.placeholder).toBe(en.rowNotePlaceholder);
        expect(follows(name, note)).toBe(true);
        expect(follows(note, prep)).toBe(true);
        // The food picker is labelled "Counted as", and shows the matched food, not the cook's words.
        const counted = within(sheet).getByText(en.rowCountedAsLabel);
        expect(follows(counted, name)).toBe(true);
        expect(within(sheet).getByText('Arborio rice')).toBeTruthy();
    });

    it('typing in the two fields reaches the draft, and clearing the name leaves it empty (NULL on the wire)', async () => {
        const user = userEvent.setup();
        const seen: RecipeFormValues[] = [];
        render(<StatefulLeaf initial={[SAUSAGE]} seen={seen} />);

        await user.click(screen.getByRole('button', { name: /^Edit 300 g sweet Italian sausage/u }));
        const sheet = screen.getByRole('dialog');

        await user.type(within(sheet).getByLabelText(en.rowNoteLabel), '9 inch');
        await user.clear(within(sheet).getByLabelText(en.rowDisplayTextLabel));

        expect(seen.at(-1)?.ingredients[0]).toMatchObject({ note: '9 inch', displayText: '' });
        expect(toCreateRecipeInput(seen.at(-1) as RecipeFormValues).ingredients[0]).not.toHaveProperty('displayText');
    });
});

describe('RecipeIngredientsFields (web) — a stand-in row that holds the cook’s words', () => {
    const HIDDEN: UnkeyedFormIngredient = {
        ...RICE,
        name: undefined,
        resolutionStatus: FoodResolutionStatus.RESOLVED_UNAVAILABLE,
        displayText: 'my secret blend',
    };

    it('keeps the stand-in chip and says "Not counted" in place of "Counted as"', () => {
        render(<StatefulLeaf initial={[HIDDEN]} />);

        expect(screen.getByText(standIns.privateFood)).toBeTruthy();
        expect(screen.getByText(en.rowNotCounted)).toBeTruthy();
        expect(screen.queryByText(/Counted as/u)).toBeNull();
    });
});

/**
 * From a wide container the row editor opens inline ONLY when the window is tall enough for it, in the cook's own text
 * size (`inlineEditorFit.ts`); otherwise it opens as the sheet, whose Done and Cancel stay pinned. The choice is made when
 * the editor opens and held until it closes, so a resize or a text-size change under an open editor never swaps its frame.
 */
describe('RecipeIngredientsFields (web) — inline only when it fits', () => {
    const SALT: UnkeyedFormIngredient = { ...RICE, ingredientId: 'b', name: 'Salt' };
    const KEY_OF_SECOND = withLineKeys([RICE, SALT])[1]!.key;

    const setWindow = (height: number, rootFontPx: number): void => {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
        document.documentElement.style.fontSize = `${String(rootFontPx)}px`;
        window.dispatchEvent(new Event('resize'));
    };

    afterEach(() => {
        document.documentElement.style.fontSize = '';
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: TALL_WINDOW_PX });
    });

    it('opens inline in a tall window at the default text size', async () => {
        layout.container = 'regular';
        setWindow(TALL_WINDOW_PX, 16);
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('opens the sheet from a wide container when the cook’s text size leaves no room for it', async () => {
        layout.container = 'regular';
        setWindow(TALL_WINDOW_PX, 32);
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));

        const sheet = screen.getByRole('dialog', { name: 'Salt' });

        expect(within(sheet).getByLabelText(en.rowAmountLabel)).toBeTruthy();
        expect(within(sheet).getByRole('button', { name: en.rowDone })).toBeTruthy();
    });

    it('opens the sheet from a regular container narrower than 43 rem, and inline from 43 rem', async () => {
        layout.container = 'regular';
        setWindow(TALL_WINDOW_PX, 16);
        const user = userEvent.setup();

        layout.widthPx = 43 * 16 - 1;
        const narrower = render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));
        expect(screen.getByRole('dialog', { name: 'Salt' })).toBeTruthy();
        narrower.unmount();

        layout.widthPx = 43 * 16;
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();
    });

    it('opens a linked row as the sheet too, when there is no room', () => {
        layout.container = 'regular';
        setWindow(TALL_WINDOW_PX, 32);
        render(<StatefulLeaf initial={[RICE, SALT]} initialLine={KEY_OF_SECOND} />);

        expect(screen.getByRole('dialog', { name: 'Salt' })).toBeTruthy();
    });

    it('opens the sheet in a short window at the default text size', async () => {
        layout.container = 'regular';
        setWindow(600, 16);
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));

        expect(screen.getByRole('dialog', { name: 'Salt' })).toBeTruthy();
    });

    it('keeps an open editor in the frame it opened in, and chooses again at the next opening', async () => {
        layout.container = 'regular';
        setWindow(TALL_WINDOW_PX, 16);
        const user = userEvent.setup();
        render(<StatefulLeaf initial={[RICE, SALT]} />);

        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));
        act(() => setWindow(TALL_WINDOW_PX, 32));

        // The text got larger under the open editor: it stays inline, with its fields where the cook left them.
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(within(rowItems()[1]!).getByLabelText(en.rowAmountLabel)).toBeTruthy();

        await user.click(screen.getByRole('button', { name: en.rowDone }));
        await user.click(screen.getByRole('button', { name: 'Edit 300 g Salt' }));

        expect(screen.getByRole('dialog', { name: 'Salt' })).toBeTruthy();
    });
});
