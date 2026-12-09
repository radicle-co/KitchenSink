/*
 * ⚠️ GENERATED FILE — DO NOT EDIT.
 *
 * Copied verbatim from the recipe service, which AUTHORS the wire contract. Edit the
 * source and regenerate: `npm run contract:generate --workspace=@kitchensink/recipe-service`.
 *
 * CI fails on any difference between this directory and a fresh regeneration, so a hand-edit here is
 * discarded rather than shipped.
 */
// Source: packages/services/recipe-service/src/recipes/recipes.schema.ts

/**
 * AUTHORED WIRE CONTRACT for the recipes vertical (`/api/v1/recipes…`) — the request ENVELOPES this service
 * serves, composed from the recipe domain's own bound Value Objects.
 *
 * SOURCE OF TRUTH; copied verbatim into `@kitchensink/schema-recipe`, so it may import ONLY `zod`,
 * `@kitchensink/recipe-core`, and flat sibling `*.schema.js` modules (allowlist in `contract/config.ts`).
 *
 * DESIGN PATTERN: Composition over Value Objects. Every field is one of `recipe-core`'s bound schemas; this file
 * adds only the ENVELOPE, adapted into Nest through `dto/*.dto.ts` (`createZodDto`) so the shape the pipe
 * enforces and the shape the contract publishes are ONE OBJECT.
 *
 * ⚠️ OWNER RULING — every character limit, numeric ceiling and charset rule lives in `recipe-core`'s
 * `recipeRequestBounds.ts`, NOT here, so an editor's character counter, this service's validation and the
 * published contract are ONE number. ⛔ Do NOT re-declare a bound here to "keep the contract self-contained".
 * `recipe-core` owns the VALUE constraint; THIS FILE owns the ENVELOPE (that a create body has a title at all,
 * and that it is required) — the half that satisfies §15.2 / ADR-0014.
 *
 * ⚠️ Every field reaching a bounded column carries that column's ceiling: `servings`, `prepTimeMinutes`,
 * `cookTimeMinutes`, `totalTimeMinutes`, `timerSeconds` and `expectedVersion` → `integer` (int4); the four
 * per-line nutrition overrides → `numeric(8,2)`. Unbounded, `servings: 9999999999` passed validation and failed
 * at the INSERT (Postgres `22003`), which `ApiExceptionFilter` collapses to a generic **500**.
 * `src/database/__tests__/storageCapacity.test.ts` asserts this per column as an ASSERTION, never a derivation:
 * nothing here imports a drizzle type, and no storage type is ever a wire type.
 *
 * Every request body is `z.strictObject` (GR-017 §17-c), INCLUDING the nested line/step shapes — a misspelled
 * `userProteinG` in an ingredient line is the same silent partial write, so top-level-only strictness would be
 * cosmetic. `updateRecipeRequestSchema` inherits it through `.omit().partial().extend()` off the shared base (zod carries the
 * `catchall`). ⚠️ The ONE non-strict shape is {@link listRecipesQuerySchema}, a READ query — see its own note.
 *
 * The `.min(1)`s on `title`, `cuisine`, `steps[].instruction` and `ingredients[].notes` fix a body the server
 * could SEND that no client could READ (`recipe-core`'s response schemas reject `''`, so the typed client threw
 * on reading back what it had just written). `description` deliberately still accepts `''` — see
 * `recipeDescriptionSchema`'s own note.
 */
import { z } from 'zod';

import {
    SOURCE_CORRECTION_GROUNDS,
    SOURCE_CORRECTION_REASON_MAX_LENGTH,
    ingredientQuantitySchema,
    paginatedResponseSchema,
    recipeCuisineSchema,
    recipeDescriptionSchema,
    recipeDetailSchema,
    recipeDifficultySchema,
    recipeMealTypeSchema,
    recipeExpectedVersionSchema,
    recipeIngredientGroupLabelSchema,
    recipeIngredientIdSchema,
    recipeIngredientDisplayTextSchema,
    recipeIngredientNoteSchema,
    recipeIngredientPreparationSchema,
    recipeIngredientSourceLineSchema,
    recipeIngredientSourcePhraseSchema,
    recipeIngredientUnitSchema,
    recipeLineNutritionSchema,
    recipeListMemberSchema,
    recipeMinutesSchema,
    recipeSchema,
    recipeServingsSchema,
    recipeSourceAttributionSchema,
    recipeSourceUrlSchema,
    recipeStatusSchema,
    recipeStepInstructionSchema,
    recipeTimerSecondsSchema,
    recipeTitleSchema,
    recipeVisibilitySchema,
    statedMeasureSchema,
    nutritionFreshnessSchema,
    MAX_RECIPE_INGREDIENTS,
    MAX_RECIPE_LIST_PAGE_SIZE,
    MAX_RECIPE_TAGS,
    PUBLIC_CONFIRM_WORDINGS,
    RecipeSourceType,
    SOURCE_LINK_MAX_LENGTH,
    STATEMENT_WORDINGS_BY_CHOICE,
    WORDING_LOCALE_MAX_LENGTH,
    WORDING_LOCALE_MIN_LENGTH,
    parseSourceLink,
} from '@kitchensink/recipe-core';

// ── Nested request shapes ─────────────────────────────────────────────────────────────────────────

/** One ingredient line on a create/update request. Which fields are required is this file's ENVELOPE. */
export const recipeIngredientInputSchema = z.strictObject({
    /**
     * The line's binding (`food_lookups` id), from the picker. ⛔ There is no `name`: a line's name is derived by
     * following its binding (plan 002 R9), so a client string could only disagree with it.
     */
    ingredientId: recipeIngredientIdSchema,
    /**
     * What the source states — one value, two bounds, or nothing (U8/KTD-6). ⛔ Not a bare number and not a
     * number plus a loose `quantityHigh`: see `ingredientQuantitySchema`'s own docs for why the union.
     */
    quantity: ingredientQuantitySchema,
    /** Omit for a unitless line; `''` is rejected so "unitless" has ONE representation. */
    unit: recipeIngredientUnitSchema.optional(),
    /**
     * The food text this line SHOWS (persisted as `displayText`): the cook's own words ("lean ground beef"), chosen once
     * when the line was written. Omit to show the bound food's name.
     *
     * ⛔ NOT the preparation, and not a food name. See `preparation` below and `0030_ingredient_preparation_and_group.sql`
     * for why they are separate facts. It was the wire field `notes` until 2026-11-08.
     */
    displayText: recipeIngredientDisplayTextSchema.optional(),
    /** A dimension the cook wrote in parentheses after the amount ("9 inch"), shown beside the food (migration 0063). */
    note: recipeIngredientNoteSchema.optional(),
    /**
     * How THIS recipe prepares the food — `finely chopped`, `at room temperature` (plan U26).
     *
     * ⛔ ON THE BASE, and therefore inherited by `PATCH` — the deliberate OPPOSITE of the recipe-level
     * `source`. ADR-0023 keeps `source` off the base because `updateRecipeRequestSchema` derives from it,
     * so a field placed there "would let ANY caller re-classify an existing recipe as `imported_public`
     * after creation, bypassing the policy" — an AUTHORIZATION concern about a field VALUE with a
     * cross-user reputational harm behind it. A preparation classifies nothing, gates nothing and is read
     * by no policy, so that reasoning does not reach it.
     *
     * ⚠️ Nor does the verification gate's: that ADR's `statedMeasure` addendum explicitly refuses to treat
     * the gate as an authorization surface ("a parser-quality control, not an integrity control against a
     * hostile client"). `verificationKey` hashes identity, both quantity bounds, the unit and the stated
     * measure — a preparation is in none of it — so there is nothing here to steer either way.
     *
     * ⛔ And create-only would be ACTIVELY WRONG: `versions.service.ts` restores by rebuilding an UPDATE
     * body, so a create-only field could never be restored at all, and `replaceForRecipe` re-inserts every
     * line on any PATCH that supplies `ingredients` — which both shipped clients always do.
     *
     * Omit when the line states none; `''` and whitespace-only are rejected, so absence has ONE spelling.
     */
    preparation: recipeIngredientPreparationSchema.optional(),
    /**
     * The section this line belongs to — `For the marinade`, `Dry` (plan U27).
     *
     * ⛔ FREE TEXT, never an enum (owner ruling 2026-08-24). Dry/wet as a per-line ATTRIBUTION was dropped:
     * it is a property of the FOOD rather than of a recipe's use of it, and where it matters to a cook it
     * means MIXING ORDER — the same axis as "For the sauce". "Dry" and "Wet" survive as two labels among
     * many, which is why a closed set will not do: it could not express "For the crust".
     *
     * ⛔ PER LINE, and NOT a `(group, lines[])` structure. A structure can represent a group with no lines,
     * which this cannot — so such a group would survive in an editor, vanish on save, and read to the cook
     * as a section that deleted itself. It also makes "move a line to another section" a single-field
     * update rather than a splice, which is where a line's other fields get dropped.
     *
     * Sections are folded from CONSECUTIVE RUNS of equal labels in array order, never grouped by label
     * identity — folding by identity would REORDER the recipe. An ungrouped recipe omits the key on every
     * line and renders as a plain flat list with no section chrome.
     *
     * On the BASE for the same reason as `preparation`: a cook regroups lines while editing.
     */
    groupLabel: recipeIngredientGroupLabelSchema.optional(),
    userCalories: recipeLineNutritionSchema.optional(),
    userProteinG: recipeLineNutritionSchema.optional(),
    userCarbsG: recipeLineNutritionSchema.optional(),
    userFatG: recipeLineNutritionSchema.optional(),
});

/** One ingredient line on a create/update request. */
export type RecipeIngredientInput = z.infer<typeof recipeIngredientInputSchema>;

/**
 * One ingredient line on a CREATE request — the base line plus the raw source line it was transcribed from
 * (plan U11/U14).
 *
 * ⛔ A SEPARATE ELEMENT SCHEMA, and {@link createRecipeRequestSchema} overrides the base's `ingredients` key
 * with an array of THIS one. It is the same reasoning `recipeSourceInputSchema` states for the recipe-level
 * `source` field, one level down: `updateRecipeRequestSchema` derives from `createRecipeRequestBaseSchema`,
 * so an element field placed on {@link recipeIngredientInputSchema} would be inherited by
 * `PATCH /api/v1/recipes/{id}` — and a source line is a CREATE-time fact for a sharper reason than
 * provenance is.
 *
 * A source line is what U11's gate checks our parse AGAINST, and the gate's verdicts are memoized ACROSS
 * USERS (`ingredient_resolution_memos`, migration 0021). A caller able to re-assert a source line on `PATCH`
 * could therefore steer a judgement: state a line that agrees with a wrong parse, collect an `agree` verdict,
 * and have the resulting memo bind that resolution for everyone else. Create-only keeps the fact the gate
 * judged identical to the fact that was transcribed.
 *
 * ⛔ A CREATE-ONLY WIRE FIELD IS NOT A CREATE-ONLY FACT, and conflating the two was a real defect caught in
 * review. `replaceForRecipe` deletes and re-inserts the whole line set whenever a `PATCH` supplies
 * `ingredients` — and BOTH shipped clients supply it on every save (`toUpdateRecipeInput` spreads
 * `toCreateRecipeInput`, which always emits the array), so there is no metadata-only `PATCH` from any app.
 * Left alone, fixing a typo in an imported recipe's TITLE would silently destroy every source line on it.
 * The transcription is therefore carried forward server-side by the pure
 * `recipes/domain/transcriptionCarryForward.ts`: a line keeps its source line when its identity, both quantity
 * bounds and its unit are unchanged, and loses it when any of them moves — because that tuple is exactly
 * what a verdict about the line is keyed on, so a change to it makes the old transcription describe a
 * different judgement. The wire stays create-only; the FACT survives an edit that did not change it.
 */
export const createRecipeIngredientInputSchema = recipeIngredientInputSchema.extend({
    /**
     * What the cook's source LINE said, verbatim. Omit for an authored line — there is no source for our
     * parse to disagree with, which is a stated non-conclusion rather than a gap.
     */
    sourceLine: recipeIngredientSourceLineSchema.optional(),
    /**
     * The ingredient PHRASE the parse lifted out of `sourceLine` — `all-purpose flour` from
     * `2 cups all-purpose flour, sifted` (owner ruling 2026-08-31, U15 report "Owner rulings" §3).
     *
     * ⛔ THE MEMO TIER'S KEY GRAIN. The memo read side queries `normalizedIngredientKey(name)` — the phrase
     * a picker or importer asks with — while the gate's memo write keyed on the whole source line, so no
     * memo it ever wrote could serve any query. The producer carries this to the worker, which keys
     * `ingredient_resolution_memos` on it; absent, the worker writes NO memo rather than one at a dead
     * grain. Only clients that PARSED the line can supply it (the importer, the parse pipeline) — a
     * picker-built line has no source and never reaches the gate at all.
     *
     * ⛔ CREATE-ONLY, for a SHARPER version of `sourceLine`'s reason above: the source line is what the
     * gate judges, but this phrase IS the cross-user memo's KEY. A caller able to re-assert it on `PATCH`
     * could bind an arbitrary key to a legitimately-verified food for every user. The worker additionally
     * refuses to memoize a phrase whose tokens do not appear in the judged line — belt beside this braces.
     * Carried forward through an edit by `transcriptionCarryForward` on exactly `sourceLine`'s condition.
     */
    sourcePhrase: recipeIngredientSourcePhraseSchema.optional(),
    /**
     * What the source PRINTED, when `quantity`/`unit` above are a RESTATEMENT of it (plan U7 R35 / U11).
     *
     * ⛔ THE FIELD THAT STOPS THE GATE MANUFACTURING A FALSE DISAGREE. The importer restates a historical
     * measure at parse time — `one gill of milk` becomes `quantity: 0.5, unit: 'cup'`, because the USDA
     * household-portion table carries `cup` and has never heard of a gill — and until this field existed the
     * gill survived only as prose in `notes` and `sourceLine`. U11's gate builds its question from
     * `quantity`/`unit`, so the model was shown `one gill of milk` beside `0.5 cup` and asked whether they
     * agree. They do not, and it is right to say so about a line we parsed CORRECTLY. U11 ranks a wrong
     * DISAGREE as the unacceptable direction, because it withholds nutrition from a correct line.
     *
     * Omit it whenever `quantity`/`unit` are what the source itself said — which is every authored line and
     * every line stating a modern unit. Its PRESENCE is the disclosure that a restatement happened, exactly
     * as `RecipeNutrition.rangeDerivedBound`'s is; there is no "not applicable" value.
     *
     * ⛔ CREATE-ONLY, on this element schema and never on {@link recipeIngredientInputSchema} — the same
     * ADR-0023 shape `sourceLine` rides, for a SHARPER version of the same reason. A source line is what the
     * gate checks our parse AGAINST, so a lie in it is visible to the model; a stated measure IS the parse
     * the model is shown, so a lie in it is invisible. Letting `PATCH` re-assert one would hand any caller a
     * way to steer a verdict that `ingredient_resolution_memos` then memoizes ACROSS USERS. The FACT survives
     * an edit through `recipes/domain/transcriptionCarryForward.ts`, which carries it forward beside the
     * source line and drops it on exactly the same condition.
     */
    statedMeasure: statedMeasureSchema.optional(),
});

/** One ingredient line on a create request. */
export type CreateRecipeIngredientInput = z.infer<typeof createRecipeIngredientInputSchema>;

/** One instruction step on a create/update request. The server assigns `stepNumber` from array order. */
export const recipeStepInputSchema = z.strictObject({
    instruction: recipeStepInstructionSchema,
    /** Omitted means "no timer" — the only thing the read projection can produce; the bound is strictly positive. */
    timerSeconds: recipeTimerSecondsSchema.optional(),
});

/** One instruction step on a create/update request. */
export type RecipeStepInput = z.infer<typeof recipeStepInputSchema>;

// ── Requests ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The scope a principal must hold in its token's SIGNED `public_metadata` to declare a curated public-domain
 * import (`imported_public`).
 *
 * ⚠️ PUBLISHED ON THE CONTRACT DELIBERATELY. It is not an implementation detail: a caller cannot mint a
 * usable curator token without knowing the string, and the import tooling that does so must read the value
 * rather than restate it — a second copy of an authorization identifier is the kind of drift that fails
 * OPEN. `provenancePolicy.ts` imports it from here; nothing re-declares it.
 *
 * The GRANT itself is administered out of band, in Clerk, on the signing key's authority — see ADR-0023.
 */
export const CURATOR_IMPORT_SCOPE = 'recipes:import:public';

/**
 * The provenance a caller may DECLARE on `POST /api/v1/recipes` (004-FR-024 / 004-FR-025, ADR-0023).
 *
 * ⚠️ A DISCRIMINATED UNION, not an object with optional fields, and that choice is the requirement rather
 * than a style preference. `imported_public` asserts "this content came from somewhere else, and here is
 * where"; a declaration carrying that claim with no URL and no attribution is the false-attribution hazard
 * 004-FR-025 exists to prevent. Making the two fields REQUIRED on that member — and UNREPRESENTABLE on
 * `user_created`, where they would mean nothing — turns "an import must be attributed" from a rule the
 * service enforces into a state the wire cannot express.
 *
 * ⛔ `imported_physical` and `imported_paid` are not declarable through `source`, which is the curator's field. A cook
 * gives a recipe `imported_physical` through the recipe's own `book` statement and `imported_paid` through its
 * `paid_site` statement (`004-FR-014a`, #374). A private recipe uses a private slot whatever its label (`004-FR-028`).
 *
 * ⛔ It is also NOT on {@link createRecipeRequestBaseSchema}. `updateRecipeRequestSchema` derives from that
 * base through `.omit().partial()`, so a field placed there is inherited by `PATCH /api/v1/recipes/{id}` —
 * which would let ANY caller re-classify an existing recipe as `imported_public` after creation, bypassing
 * the provenance policy entirely (it runs only on create). `recipes.schema.test.ts` pins the absence.
 *
 * WHO may declare what is NOT decided here. This schema owns the legal SHAPE; the grant rule lives in the
 * pure `evaluateProvenance` policy, so a denial is a `403` about the caller rather than a `400` about the
 * body.
 */
export const recipeSourceInputSchema = z.discriminatedUnion('sourceType', [
    z.strictObject({ sourceType: z.literal(RecipeSourceType.USER_CREATED) }),
    z.strictObject({
        sourceType: z.literal(RecipeSourceType.IMPORTED_PUBLIC),
        sourceUrl: recipeSourceUrlSchema,
        sourceAttribution: recipeSourceAttributionSchema,
    }),
]);

/** The provenance a caller declared on a create request, if any. */
export type RecipeSourceInput = z.infer<typeof recipeSourceInputSchema>;

/**
 * A public web page's citation is its address, http(s) only: a `javascript:` or `file:` URL is not a source.
 *
 * The statement's `public_web` member below is the ONE spelling of "copied from a public web page": the bulk import
 * (`import.schema.ts`, ADR-0072 section 9) composes it into its own statement union, and a recipe's own `statement`
 * (ADR-0089) uses it as it stands. It lives here, not in `import.schema.ts`, because that file composes THIS one.
 */
const citationUrlSchema = z.url({ protocol: /^https?$/ }).max(SOURCE_LINK_MAX_LENGTH);

/**
 * "I wrote this" (ADR-0072 section 9): the cook's attestation that the recipe is their own words. It carries no citation, so
 * the wire cannot say "my own" and name a source at once. Loose, like {@link publicWebStatementSchema}: each place that
 * accepts it applies `.strict()` to its own union, and the bulk import composes this same member into its statement union.
 */
export const authoredStatementSchema = z.object({ kind: z.literal('authored') });

/**
 * "From another person" (ADR-0108, amending ADR-0072 section 9): the cook says the recipe is someone else's. Like
 * {@link authoredStatementSchema} it carries no citation. Loose: the bulk import applies `.strict()` to its request member
 * and reads the response loose.
 */
export const fromPersonStatementSchema = z.object({ kind: z.literal('fromPerson') });

/** The longest citation a statement carries: a book's or a paid site's, the same bound as a web address. */
export const STATEMENT_CITATION_MAX_LENGTH = SOURCE_LINK_MAX_LENGTH;

/** A citation: a non-blank text of bounded length. A blank citation is a second spelling of "none". */
export const citationTextSchema = z
    .string()
    .min(1)
    .max(STATEMENT_CITATION_MAX_LENGTH)
    .refine((value) => value.trim() !== '', { message: 'citation is blank' });

/**
 * "From a cookbook or magazine": a book, with its citation. Loose, like {@link publicWebStatementSchema}: each place that
 * accepts it applies `.strict()` to its own union, and the bulk import composes this same member into its statement union.
 * It lives here, next to the other members, because a recipe's own `statement` composes it too.
 */
export const bookStatementSchema = z.object({ kind: z.literal('book'), citation: citationTextSchema });

/**
 * "From a paid website", with its citation: the same shape as {@link bookStatementSchema}, and loose for the same reason.
 * A citation is attribution text, not an address (`004-FR-014a` statement 5), so it fills no source address or site.
 */
export const paidSiteStatementSchema = z.object({ kind: z.literal('paid_site'), citation: citationTextSchema });

/** "Copied from a public web page", with its address. Loose, so a response read tolerates a newer server's field. */
export const publicWebStatementSchema = z.object({ kind: z.literal('public_web'), citation: citationUrlSchema });

/**
 * The one refinement that makes a copied web address a usable source (`parseSourceLink`), as the `refine` arguments both web
 * statements spread, so the bulk import's statement and a recipe's own statement cannot read "usable" differently.
 */
const USABLE_SOURCE_LINK: [
    check: (statement: { readonly citation: string }) => boolean,
    params: { message: string; path: string[] },
] = [
    (statement) => parseSourceLink(statement.citation).ok,
    { message: 'citation is not a public web page address', path: ['citation'] },
];

/**
 * The refined "copied from a public web page" member: the address must be a usable source, not just an address.
 *
 * ⛔ Our own site, `localhost` and a bare IP are refused here, by the same reading (`parseSourceLink`) the editor uses, so the
 * client's "that is not a source" and the server's `400` are one rule. The refinement sits on this member, which the bulk
 * import composes into its own statement union (`import.schema.ts`) and a recipe's own `statement` composes into its union below.
 */
export const recipeStatementSchema = publicWebStatementSchema.strict().refine(...USABLE_SOURCE_LINK);

/**
 * Which wording of the copy a cook was shown, and in which language: a KEY into one of recipe-core's closed lists, never the
 * text (the attestation record, migration 0088). The version is a closed enum per place it is used, so a wording that does
 * not belong to the choice is a `400` and cannot be recorded against it. The locale is only bounded: the set of languages the
 * apps ship is theirs to grow.
 *
 * @param versions - The wording keys this place accepts.
 * @returns A strict `{ version, locale }` object.
 */
const wordingOf = <const Versions extends readonly [string, ...string[]]>(versions: Versions) =>
    z.strictObject({
        version: z.enum(versions),
        locale: z.string().min(WORDING_LOCALE_MIN_LENGTH).max(WORDING_LOCALE_MAX_LENGTH),
    });

/**
 * "Copied from a public web page" as a recipe's OWN statement carries it: the web member, an OPTIONAL wording, and the same
 * refinement as {@link recipeStatementSchema} (the one reading of "a usable source"). Extended BEFORE the refinement, because
 * a refined schema cannot be extended.
 *
 * The wording is optional because the editor's Source row states this member without asking the cook anything: it shows no
 * wording, so it sends none and no attestation is recorded (the source and its evidence still are). The sheet's "From a web
 * page" answer shows its words and sends the wording, which is recorded.
 */
const ownWebStatementSchema = publicWebStatementSchema
    .extend({ wording: wordingOf(STATEMENT_WORDINGS_BY_CHOICE.publicWeb).optional() })
    .strict()
    .refine(...USABLE_SOURCE_LINK);

/**
 * What a cook says about where THIS recipe came from, on a create, an update or a set-visibility (ADR-0089): "I wrote this", the
 * address they pasted, a cookbook, or "from another person".
 *
 * ⚠️ NOT the curator's `source` ({@link recipeSourceInputSchema}). That one is grant-gated and carries its own attribution;
 * this one is open to any cook and the server derives the label, the address and the site from it (`evaluateProvenance`).
 * The two never travel together: a body carrying both is a `400` (the service answers it, because a refinement on the
 * create body would stop `importRecipeSchema` picking from it).
 *
 * ⚠️ A DISCRIMINATED UNION of strict members, so "I wrote this" with a citation is a state the wire cannot say. Every member
 * carries the `wording` the cook was shown (the attestation record), except that the web member may omit it: the editor's
 * Source row shows no wording. They are this union's own members, NOT the shared ones the bulk import composes: the import
 * states no wording yet (it is the paste team's), so its wire is unchanged.
 *
 * `fromPerson` ("another person's recipe") has no source kind and no label today: it records the cook's word and keeps the
 * recipe private. A cookbook (`book`) is `imported_physical` and a paid website (`paid_site`) is `imported_paid`: both are private only.
 */
export const recipeOwnStatementSchema = z.discriminatedUnion('kind', [
    authoredStatementSchema.extend({ wording: wordingOf(STATEMENT_WORDINGS_BY_CHOICE.authored) }).strict(),
    ownWebStatementSchema,
    bookStatementSchema.extend({ wording: wordingOf(STATEMENT_WORDINGS_BY_CHOICE.book) }).strict(),
    paidSiteStatementSchema.extend({ wording: wordingOf(STATEMENT_WORDINGS_BY_CHOICE.paidSite) }).strict(),
    z.strictObject({
        kind: z.literal('fromPerson'),
        wording: wordingOf(STATEMENT_WORDINGS_BY_CHOICE.fromPerson),
    }),
]);

/** A recipe's statement, as a create or an update request carries it. */
export type RecipeStatementInput = z.infer<typeof recipeOwnStatementSchema>;

/**
 * The passive line the cook saw beside the Public choice (the attestation record): "this is your recipe to publish". It is
 * REQUIRED on any request whose result BECOMES published and public, and is recorded, once, as an implicit attestation. A
 * request that needs it and has none is `400 INVALID_VISIBILITY` with `details.reason: 'PUBLIC_CONFIRMATION_REQUIRED'`.
 *
 * Either the wording a screen showed (recorded), or the API-writer MARKER `{ apiWriter: true }` (satisfies the duty, records
 * nothing). The wire accepts both; the SERVICE accepts the marker only from a test principal, because a row that says "the
 * cook saw this line" must never be written for a line no one saw (`400 INVALID_VISIBILITY`, reason
 * `API_WRITER_CONFIRMATION_FORBIDDEN`, for anyone else).
 */
export const publicConfirmationSchema = z.union([
    wordingOf(PUBLIC_CONFIRM_WORDINGS),
    z.strictObject({ apiWriter: z.literal(true) }),
]);

/** The confirmation a request carries. */
export type PublicConfirmationInput = z.infer<typeof publicConfirmationSchema>;

/**
 * The client's word that content was PASTED into the recipe (the statement rule). Only ever `true`: a body cannot say "it was
 * not pasted", because the server keeps the fact once set (`content_pasted_at` is written with `COALESCE`, never cleared), so
 * the flag can only make the rule stricter. ABSENT means no claim, and a recipe with no claim reads as typed.
 *
 * ⚠️ Not on any response: the fact is an input to the rule (`statementRequiredOf`), and the owner reads its result
 * (`publicNeedsStatement`), never the fact.
 */
const contentPastedSchema = z.literal(true).optional();

/**
 * Body of `POST /api/v1/recipes`.
 *
 * `ownerId` is deliberately absent and unaccepted: ownership comes from the verified principal, so there is no
 * field for a caller to smuggle one through, and the STRICT object answers `400` if one is sent.
 *
 * ⚠️ `deviceLabel` USED TO SIT HERE, and its removal is a RULING rather than an oversight. The owner ruled
 * on **2026-08-26** that device attribution comes out entirely — *"I don't care what device they were on
 * when they edited something."* Nothing ever sent the field (no writer existed in either app or in the
 * typed client), so every persisted value was NULL and the attribution it fed never rendered. Because this
 * object is STRICT, a body that still carries it is now REJECTED with a `400` rather than silently
 * stripped; that is the intended behaviour, and `recipes.schema.test.ts` pins it.
 *
 * ⚠️ `steps` and `dietaryFlags` carry no upper CARDINALITY bound, matching what the DTO enforced; both are bounded
 * in practice only by the 100 kB JSON body limit. The asymmetry with `ingredients` (100) and `tags` (50) is
 * flagged for a product decision rather than resolved by guessing a number here.
 */
const createRecipeRequestBaseSchema = z.strictObject({
    title: recipeTitleSchema,
    description: recipeDescriptionSchema.optional(),
    cuisine: recipeCuisineSchema.optional(),
    /**
     * Author-stated difficulty (FR-001b). `.optional()` and NOT `.nullable()`: on create there is nothing to
     * clear, so an omit is "the author stated none" and an explicit `null` is rejected.
     */
    difficulty: recipeDifficultySchema.optional(),
    /**
     * Author-stated meal type (plan U34). On the BASE, deliberately — unlike `source`, which sits on the
     * CREATE extension so a PATCH can never re-classify a recipe's PROVENANCE (ADR-0023), meal type is an
     * ordinary editorial field a cook changes their mind about, so it must be editable by PATCH.
     *
     * `.optional()` and NOT `.nullable()` here, exactly as for `difficulty` above: on create there is nothing
     * to clear. The UPDATE schema adds the `null` clear sentinel.
     */
    mealType: recipeMealTypeSchema.optional(),
    /** Defaults to `public` SERVER-side, so an omitted field stays distinguishable from an explicit choice. */
    visibility: recipeVisibilitySchema.optional(),
    /** Publication status (W8-a.3). Defaults to `published` server-side; the wizard's Save-Draft sends `draft`. */
    status: recipeStatusSchema.optional(),
    ingredients: z.array(recipeIngredientInputSchema).max(MAX_RECIPE_INGREDIENTS),
    steps: z.array(recipeStepInputSchema),
    servings: recipeServingsSchema,
    prepTimeMinutes: recipeMinutesSchema,
    cookTimeMinutes: recipeMinutesSchema,
    /** Independent of prep + cook: a recipe may have inactive time (rest, marinate, chill) in neither. */
    totalTimeMinutes: recipeMinutesSchema,
    tags: z.array(recipeListMemberSchema).max(MAX_RECIPE_TAGS).optional(),
    dietaryFlags: z.array(recipeListMemberSchema).optional(),
});

/**
 * Body of `POST /api/v1/recipes`.
 *
 * ⛔ The PUBLISH FLOOR is not stated here. `ingredients`, `steps` and `cuisine` may all be absent or empty on the
 * wire, because what Publish needs is a property of the STATE a write leaves, judged once by
 * `recipes/domain/publishPolicy.ts` (`evaluatePublication`) in `RecipesService`. The refinements that used to sit here
 * were the partial half of that rule: an update body cannot see what is stored, and they fired only when a body
 * carried `status`, so a "Save changes" PATCH could empty a published recipe. A body that publishes too little is
 * answered `400 PUBLISH_REQUIREMENTS_UNMET`, naming what is missing. An ABSENT `status` means `published`, resolved
 * once in the service.
 */
export const createRecipeRequestSchema = createRecipeRequestBaseSchema
    // ⚠️ `.extend()` on the CREATE schema, never on the BASE — see `recipeSourceInputSchema`'s note. The base
    // is what `updateRecipeRequestSchema` derives from, so a provenance field placed there becomes a
    // provenance field on `PATCH`, and provenance is a create-time fact.
    .extend({
        source: recipeSourceInputSchema.optional(),
        // The cook's pasted web link (ADR-0089). Never together with `source`: the service answers that `400`.
        statement: recipeOwnStatementSchema.optional(),
        contentPasted: contentPastedSchema,
        publicConfirmation: publicConfirmationSchema.optional(),
        // ⚠️ OVERRIDES the base's `ingredients` key with the widened element — see
        // `createRecipeIngredientInputSchema`. The cardinality bound is restated because `.extend()` replaces
        // the whole field; `ingredientArrayCap.test.ts`-style identity is preserved by composing the SAME
        // `MAX_RECIPE_INGREDIENTS` constant rather than a second number.
        ingredients: z.array(createRecipeIngredientInputSchema).max(MAX_RECIPE_INGREDIENTS),
    });

/** Request body for creating a recipe. */
export type CreateRecipeRequest = z.infer<typeof createRecipeRequestSchema>;

/** What the cook chose for a save of a held published public recipe (heldPublicSave KTD-9). */
export const heldSaveSchema = z.enum(['private', 'hide']);

/** One value of {@link heldSaveSchema}. */
export type HeldSave = z.infer<typeof heldSaveSchema>;

/**
 * Body of `PATCH /api/v1/recipes/{id}` — a partial update carrying the optimistic-concurrency token.
 *
 * ⚠️ `visibility` is deliberately ABSENT: it is set through `PATCH /api/v1/recipes/{id}/visibility`, where the
 * C-004 policy evaluator decides whether the transition is allowed. The document used to advertise it here (it
 * came free with `.partial()`) while the service STRIPPED it — a field the contract offered and the server
 * ignored, which is what let the app-side `toUpdateRecipeInput` projection keep sending it. Omitting it makes the
 * document true, and because this body is STRICT a caller that still sends one now gets a `400`.
 *
 * `difficulty` is the three-state field (FR-001b), and the states are NOT interchangeable: ABSENT = leave
 * unchanged, a VALUE = set it, explicit `null` = CLEAR it back to "not stated". Without the `null` sentinel,
 * `Partial<>`'s omitted-means-unchanged rule would make "not stated" reachable only at create time, so a user who
 * ever set a difficulty could never remove it.
 */
export const updateRecipeRequestSchema = createRecipeRequestBaseSchema.omit({ visibility: true }).partial().extend({
    expectedVersion: recipeExpectedVersionSchema,
    difficulty: recipeDifficultySchema.nullable().optional(),
    // Three-state for the SAME reason as `difficulty` above: `Partial<>` makes an omit mean "unchanged",
    // so clearing a stated meal type needs its own spelling on the wire, and an explicit `null` is it.
    // Without this line a cook who ever chose "dinner" could never get back to "not stated".
    mealType: recipeMealTypeSchema.nullable().optional(),
    // Three-state again (owner rulings 2026-10-13): a cook who empties the Cuisine field must be able to clear it.
    // Clearing the cuisine of a PUBLISHED recipe that needs one is refused by the publish policy, not here.
    cuisine: recipeCuisineSchema.nullable().optional(),
    // Three-state (ADR-0089, ADR-0093 section 8): ABSENT leaves the source alone, a statement
    // sets it, and an explicit `null` removes it. The editor's draft checkpoints may create the row before the cook pastes
    // the link, so the link has to be settable on a draft. The first publish does not lock it. A source the cook did not state, a clone
    // inherited, or "From another person" (stored, or attested with no statement left) is locked, and the service answers `403 FORBIDDEN` (`details.reason: 'SOURCE_LOCKED'`). `source` is still never accepted here.
    statement: recipeOwnStatementSchema.nullable().optional(),
    // The cook's own choice for a save of a published public recipe that is held (heldPublicSave, KTD-8 and KTD-9). `'private'`
    // saves the edit AND makes the recipe private in this one write, using a slot like set-visibility does. `'hide'` is declared
    // so the contract is whole, and is answered as absent until the hide change set lands. ABSENT leaves today's behaviour.
    heldSave: heldSaveSchema.optional(),
    contentPasted: contentPastedSchema,
    publicConfirmation: publicConfirmationSchema.optional(),
});

/** Request body for updating a recipe. */
export type UpdateRecipeRequest = z.infer<typeof updateRecipeRequestSchema>;

/**
 * Body of `PATCH /api/v1/recipes/{id}/visibility`.
 *
 * This schema only bounds the literal. The C-004 policy evaluator in `RecipesService` still decides whether the
 * requested transition is ALLOWED for the recipe's `(sourceType, isPremium, hasSubstantiveEdit)`, so a rejected
 * transition stays a policy answer rather than becoming a validation `400`.
 */
export const setRecipeVisibilityRequestSchema = z.strictObject({
    visibility: recipeVisibilitySchema,
    // What the cook says in the SAME write as Make public, so "I wrote this" and Public are one request, not two. Not nullable:
    // clearing a statement is a PATCH's, and clearing it while making a recipe public says nothing.
    statement: recipeOwnStatementSchema.optional(),
    publicConfirmation: publicConfirmationSchema.optional(),
});

/**
 * The grant that lets a staff caller correct a confirmed source answer (ADR-0100). Granted out of band in Clerk, like
 * {@link CURATOR_IMPORT_SCOPE}, and a different string on purpose: a curator is not staff.
 */
export const SOURCE_CORRECT_SCOPE = 'recipes:source:correct';

/**
 * The answer a staff correction writes: the five answers of {@link recipeOwnStatementSchema} WITHOUT a wording, because staff
 * state no wording to anyone (no attestation is recorded for a correction; the correction record is the record). A strict union
 * of strict members, so "I wrote this" with a citation is a state the wire cannot say. A web link must be a usable source.
 */
export const sourceCorrectionAnswerSchema = z.discriminatedUnion('kind', [
    authoredStatementSchema.strict(),
    z.strictObject({ kind: z.literal('fromPerson') }),
    recipeStatementSchema,
    bookStatementSchema.strict(),
    paidSiteStatementSchema.strict(),
]);

/**
 * Request body of `POST /api/v1/recipes/{id}/source-correction` (ADR-0100): staff, who hold {@link SOURCE_CORRECT_SCOPE}, change
 * the source answer of a recipe whose answer is confirmed. `ownerAccountId` is the owner staff confirmed with the cook by the
 * mailbox challenge of the runbook; a recipe of any other owner answers as if it did not exist. `reason` is kept for audit and is
 * never logged.
 */
export const sourceCorrectionRequestSchema = z.strictObject({
    ownerAccountId: z.string().min(1).max(255),
    answer: sourceCorrectionAnswerSchema,
    ground: z.enum(SOURCE_CORRECTION_GROUNDS),
    reason: z
        .string()
        .min(1)
        .max(SOURCE_CORRECTION_REASON_MAX_LENGTH)
        .refine((value) => value.trim() !== '', { message: 'reason is blank' }),
});

/** Request body for a staff source correction. */
export type SourceCorrectionRequest = z.infer<typeof sourceCorrectionRequestSchema>;

/** Response of the correction (loose, like every response, so a client tolerates a newer server's field): `applied` when the answer changed, `unchanged` when the recipe already held it (nothing written). */
export const sourceCorrectionResponseSchema = z.object({ result: z.enum(['applied', 'unchanged']) });

/** The correction's answer. */
export type SourceCorrectionResponse = z.infer<typeof sourceCorrectionResponseSchema>;

/**
 * Query of `GET /api/v1/recipes/{id}/source-correction`: the owner staff confirmed, as on the correction itself. Open like every
 * read query (`contract.test.ts` pins the set), so a tracking parameter a proxy adds is not a `400`.
 */
export const sourceCorrectionPreviewQuerySchema = z.object({ ownerAccountId: z.string().min(1).max(255) });

/** Query of the correction preview. */
export type SourceCorrectionPreviewQuery = z.infer<typeof sourceCorrectionPreviewQuerySchema>;

/**
 * What staff see before they apply a correction (ADR-0100 runbook): the recipe's title, owner, current answer and visibility.
 * `answer` is `null` for a recipe that holds none, which cannot be corrected. `citation` is the link for a web page, the cook's
 * citation for a book or a paid site, and `null` for "I wrote this" and "from another person". Read-only; the grant decides who
 * may ask, and a missing recipe and a wrong owner answer alike.
 */
export const sourceCorrectionPreviewSchema = z.object({
    title: z.string(),
    ownerAccountId: z.string(),
    visibility: recipeVisibilitySchema,
    answer: z
        .object({
            kind: z.enum(['own', 'person', 'webPage', 'book', 'paidSite']),
            citation: z.string().nullable(),
        })
        .nullable(),
    sourceCorrected: z.boolean(),
    /**
     * The newest correction row across the recipe and every ancestor, by recorded time (ADR-0106): the id staff send back to a
     * hold clear, which refuses if it is no longer the newest. `null` when no recipe in the chain was ever corrected.
     */
    latestCorrectionId: z.uuid().nullable(),
});

/** The correction preview. */
export type SourceCorrectionPreview = z.infer<typeof sourceCorrectionPreviewSchema>;

/**
 * Request body of `POST /api/v1/recipes/{id}/source-correction/hold-clear` (ADR-0106): staff clear a recipe's correction hold.
 * `ownerAccountId` is the owner staff confirmed, as on the correction. `correctionId` is the newest correction the preview showed
 * (`latestCorrectionId`), or `null` when it showed none; the clear is refused with `CORRECTION_NOT_LATEST` if it is no longer
 * the newest. `reason` is kept for audit and is never logged.
 */
export const sourceHoldClearRequestSchema = z.strictObject({
    ownerAccountId: z.string().min(1).max(255),
    correctionId: z.uuid().nullable(),
    reason: z
        .string()
        .min(1)
        .max(SOURCE_CORRECTION_REASON_MAX_LENGTH)
        .refine((value) => value.trim() !== '', { message: 'reason is blank' }),
});

/** Request body for a staff hold clear. */
export type SourceHoldClearRequest = z.infer<typeof sourceHoldClearRequestSchema>;

/** Response of a hold clear: `released` is the number of holds cleared, the recipe itself plus each released clone. */
export const sourceHoldClearResponseSchema = z.object({
    result: z.literal('cleared'),
    released: z.number().int().positive(),
});

/** The hold clear's answer. */
export type SourceHoldClearResponse = z.infer<typeof sourceHoldClearResponseSchema>;

/** Request body for setting a recipe's visibility. */
export type SetRecipeVisibilityRequest = z.infer<typeof setRecipeVisibilityRequestSchema>;

/**
 * Response of `GET /api/v1/recipes/private-slots` (ADR-0073): the caller's private-slot standing, for the editor and the
 * visibility control to show "N of {limit} private slots left".
 *
 * A discriminated union, so Premium cannot be mistaken for a free cook with a large number: `unlimited` carries no
 * count and no limit, and a surface that wants to show one has nothing to show. `limit` is stated by the SERVER (the
 * number lives in one pure module there and in no client), and `used` can exceed it for a cook who lost Premium with
 * more than the limit.
 *
 * ⛔ A DISPLAY fact. It is counted without the per-user lock, so it may be a moment stale; a private write is never withheld
 * on it, because the server decides every write under the lock.
 */
export const privateSlotUsageSchema = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal('limited'),
        /** The cook's private, published, undeleted recipes (every label; a draft holds no slot, ADR-0073 section 12). */
        used: z.number().int().nonnegative(),
        /** How many the cook may hold. */
        limit: z.number().int().positive(),
    }),
    z.object({ kind: z.literal('unlimited') }),
]);

/** The caller's private-slot standing. */
export type PrivateSlotUsage = z.infer<typeof privateSlotUsageSchema>;

/**
 * Body of `POST /api/v1/recipes/{id}/clone` — no client-controlled fields, so the BODY is optional.
 *
 * A clone deterministically copies the source's content and attribution and derives its visibility from the C-004
 * clone-default rule, so there is nothing for a caller to supply. `.default({})` is what makes a bodyless `POST`
 * legal, and it still does under `strictObject`, because a DEFAULT applies to an ABSENT body while the catchall
 * only judges the keys of a body that is present. A stray field is therefore a `400` — the honest answer to a
 * caller who believes this endpoint takes parameters.
 */
export const cloneRecipeRequestSchema = z.strictObject({}).default({});

/** Request body for cloning a recipe (no fields). */
export type CloneRecipeRequest = z.infer<typeof cloneRecipeRequestSchema>;

/** The list sort keys `GET /api/v1/recipes` accepts. */
export const RECIPE_LIST_SORT_BY = ['updatedAt', 'createdAt', 'title'] as const;

/** A recipe-list sort key. */
export type RecipeListSortBy = (typeof RECIPE_LIST_SORT_BY)[number];

/**
 * Query of `GET /api/v1/recipes`.
 *
 * Coerced, because a query bag is strings on the wire. `.int()` rejects `2.5` rather than truncating it — a
 * silently-truncated page size is a contract that lies about what it did. Defaults are applied HERE rather than in
 * the service, so the parsed query is always complete. `page`/`pageSize` are deliberately not `recipe-core` Value
 * Objects: the COERCION and the DEFAULTS are properties of this endpoint's query bag, not of the domain values,
 * and the only actual bound (`MAX_RECIPE_LIST_PAGE_SIZE`) is composed like every other.
 *
 * ⚠️ FORWARD-COMPATIBILITY EXEMPTION from GR-017 §17-c's `z.strictObject()` default, documented at the schema as
 * that rule requires. This is a READ query — the exemption's named case — for two concrete reasons:
 *
 *  1. **The bag is not the client's alone.** Nest hands the pipe the WHOLE parsed query string, so a strict object
 *     would `400` on anything riding along: a cache-buster, an analytics parameter, a pasted tracking tag. None
 *     changes what the endpoint returns, and refusing to list a caller's recipes over one is a pure regression.
 *  2. **A read has no silent-partial-write to prevent.** §17-c's argument is that stripping a mutating body turns
 *     a caller's mistake into a `200` and data that is not what they sent. A stripped query parameter changes
 *     nothing that persists — the caller gets the documented default and the page they would have got by omitting
 *     it — so the failure the rule makes visible does not exist here.
 *
 * The same reasoning covers `listCollectionsQuerySchema` and `ingredientSearchQuerySchema`, and
 * `contract/__tests__/contract.test.ts` pins the exempt set so a MUTATING body cannot join it by accident.
 */
export const listRecipesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_RECIPE_LIST_PAGE_SIZE).default(20),
    sortBy: z.enum(RECIPE_LIST_SORT_BY).default('updatedAt'),
});

/** Parsed pagination + sort query for listing recipes. */
export type ListRecipesQuery = z.infer<typeof listRecipesQuerySchema>;

// ── Re-exported wire shapes: the recipe entity bodies this vertical serves ──────────────────────────────────────────────

/*
 * ⚠️ RE-EXPORT, NOT RE-DECLARATION — the mechanism of a ruling, not a convenience.
 *
 * RULING: `@kitchensink/schema-recipe` is AUTHORITATIVE for every shape on the recipe wire, INCLUDING the bodies
 * that are `recipe-core` domain entities — reached by re-export from the authored schema of the vertical that
 * SERVES them, never by re-declaration. Three reasons, rather than leaving a consumer to import entity zod from
 * `recipe-core` and envelope zod from the schema package:
 *
 *  1. **It was two sources for one question.** `getRecipeById` validated its response against `recipe-core` while
 *     the collections and account reads used `@kitchensink/schema-recipe`, so "where does this endpoint's shape
 *     live?" had a per-endpoint answer. GR-017 §17-b.2 requires a client to import its wire types AND its runtime
 *     zod from the schema package, which was not even possible while nine published components' zod was unexported.
 *  2. **A parser-based guard cannot tell the two cases apart.** §17-b.1 forbids a client DECLARING a wire shape,
 *     and with entity zod legitimately arriving from `recipe-core`, an import from that package is not evidence
 *     either way. One import site makes the rule mechanically checkable.
 *  3. **The document already claims these components.** `contract/openapi.ts` publishes them, so a schema package
 *     that does not export their zod is a documented-but-unreachable contract.
 *
 * ⛔ Do NOT convert these into local declarations to make the file "self-contained": `recipe-core` remains the sole
 * AUTHOR of every entity below, and re-declaring one would manufacture exactly the drift ADR-0014 removes. The
 * GR-007 axis is untouched — every non-wire consumer keeps importing these from `recipe-core`.
 */

// ── Deferred nutrition (`POST /api/v1/recipes/nutrition-batch`) ───────────────────────────────────

/**
 * The most recipes one deferred-nutrition request may name.
 *
 * A cap is REQUIRED, not defensive, and it takes food's `MAX_NUTRITION_IDS` posture for the same reason: an
 * uncapped list turns ONE request into an unbounded `IN (…)` read plus an unbounded fan-out to the food
 * service. It is a payload / fan-out guard, not a product limit.
 *
 * ⚠️ THE NUMBER IS 500 BECAUSE 006 RULED IT, and the reason is load-bearing rather than round: REQ-IF-008
 * fixes the cap at 500 because a 90-day × 4-slot meal plan holds at most 360 entries, which is precisely
 * what makes its "exactly one request" reachable. A tighter cap here (food's 100, say) would silently make
 * that requirement unsatisfiable in a service 006 does not own.
 *
 * Exported because the CLIENT needs it: a caller with more ids than this must chunk, and it should read the
 * rule rather than reimplement it.
 */
export const MAX_NUTRITION_RECIPE_IDS = 500;

/**
 * Body of `POST /api/v1/recipes/nutrition-batch` — the recipes whose nutrition the caller wants.
 *
 * ⚠️ The CAP LIVES IN THE SCHEMA, so the rejection is the boundary parser's `VALIDATION_FAILED` `400`
 * carrying `details.fields` — the shape `recipeApiErrorSchema` publishes for it. Enforcing the cap in the
 * controller with a hand-thrown message instead would produce a `400` whose body a client validating against
 * the published contract cannot parse: the service's own error would be unreadable by the service's own
 * published schema. Food publishes `details.maxNames`/`details.fields` for exactly this reason.
 *
 * `.min(1)`: an empty list is a caller bug, and answering it with `{}` would be indistinguishable from
 * "none of the recipes you named have nutrition" — a different fact, silently substituted.
 *
 * `z.uuid()` rather than a loose string: `recipes.id` is a `uuid` column, and an unbounded string reaching
 * the `IN (…)` predicate is a `22P02` (an INSERT/SELECT-time fault surfacing as a `500`) rather than the
 * `400` it should be. It matches `addRecipeToCollectionRequestSchema.recipeId`, this API's other recipe-id
 * request field.
 *
 * ⛔ There is no `ownerId` field and the object is STRICT: the reader is the verified principal, and a
 * recipe that principal may not read is OMITTED from the response — see {@link recipeNutritionResponseSchema}.
 */
export const recipeNutritionRequestSchema = z.strictObject({
    recipeIds: z.array(z.uuid()).min(1).max(MAX_NUTRITION_RECIPE_IDS).readonly(),
});

/** Request body for the deferred nutrition lookup. */
export type RecipeNutritionRequest = z.infer<typeof recipeNutritionRequestSchema>;

/**
 * A recipe's per-serving nutrition as the wire carries it — a THREE-state fact of which exactly TWO
 * states may cross the boundary (plan: deferred calorie lookup).
 *
 * ## Why `pending` is deliberately absent
 *
 * A card is in one of three conditions: pending (the request is in flight), known, or unaccounted (we
 * asked and there is no answer). `pending` lives ONLY on the client, as the Suspense fallback while the
 * promise is unsettled, and its absence here is the enforcement: the moment a server can emit `pending`,
 * a skeleton can become permanent — a spinner rendering forever because an origin said so, with nothing
 * to retry and nothing to time out. `unaccounted` is terminal by contrast; it is the answer, not the
 * absence of one, so it can never render a spinner.
 *
 * ## Why a discriminated union replaces `hasPartialNutrition`
 *
 * That boolean was a two-valued encoding of a three-valued fact, and three call sites pinned it `true` to
 * mean "not looked up" — a meaning its own docstring does not carry ("some line could not be accounted
 * for"). One field, two meanings, no discriminant, so a reader could not tell genuinely-partial nutrition
 * from nobody-asked, and the UI could not choose between a figure, a caveat, and nothing.
 *
 * ## The KTD-3b invariant, made structural
 *
 * `calories: 0` is a factual claim that a dish contains no energy, and an outage is not evidence for it.
 * So `known` REQUIRES a number — a zero there is a real measured zero, which water and black coffee
 * genuinely have — and every failure path lands in `unaccounted`, which carries no figure for a client to
 * render by accident.
 *
 * `freshness` reaches the wire here for the first time. `FoodNutritionGateway` has computed it since plan
 * U10 and nothing ever read it, so a reader served a cached number during a food outage was never told —
 * KTD-3b says "serve stale, MARKED", and only the first half was implemented.
 */
export const recipeNutritionStateSchema = z.discriminatedUnion('state', [
    z
        .object({
            state: z.literal('known'),
            /** Per serving. A real measured zero is legal; an outage never reaches this member. */
            caloriesPerServing: z.number().nonnegative(),
            proteinG: z.number().nonnegative(),
            carbsG: z.number().nonnegative(),
            fatG: z.number().nonnegative(),
            /** `false` when some LINE could not be accounted for — the original, narrow meaning. */
            isComplete: z.boolean(),
            /** Whether the underlying food data is current, or served from cache during an outage. */
            freshness: nutritionFreshnessSchema,
            /**
             * Which bound a collapsed range's figure was taken from, when one was (R38).
             *
             * ⛔ ABSENT IS A STATEMENT, not a gap: the figure was not derived from a range at all. Publishing
             * a low-bound figure with no provenance is what R38 exists to stop — the detail view discloses it
             * and this batch, which feeds EVERY recipe card, silently did not, so one page carried two
             * opposite honesty postures about the same number.
             */
            rangeDerivedBound: z.enum(['low', 'high']).optional(),
        })
        .strict(),
    z
        .object({
            state: z.literal('unaccounted'),
            /**
             * Why there is no figure. `no_resolved_ingredients` — nothing in the recipe maps to a food yet;
             * `no_nutrient_data` — foods resolved but carry no qualifying per-100g rows; `food_unavailable`
             * — the lookup itself failed and nothing was cached; `verification_disagreement` — the U11
             * verification gate read a line's raw source text against the food we resolved it to, disagreed,
             * and this recipe's figure was WITHHELD as a result (plan U14 / R15).
             *
             * ⛔ THE FOURTH REASON IS NOT A SPELLING OF THE THIRD, and collapsing it is the conflation it
             * exists to prevent. `food_unavailable` says "come back later"; a withheld figure will not change
             * on a retry, because nothing is broken — we read the cook's own words and doubted our own match.
             * `no_nutrient_data` would be worse still: it blames the catalog for data the catalog HAD.
             *
             * ⚠️ WIRE COMPATIBILITY, decided rather than assumed. This member is `.strict()`, so it is closed
             * to EVERY additive change — a new sibling field breaks an older reader exactly as a new enum
             * member does, and there is no cheaper additive shape available here. What was checked instead is
             * the DIRECTION of the break: a client carrying the three-member enum REFUSES the value, so it
             * can never render a withheld figure as an outage, a zero, or a number. It fails closed and shows
             * nothing, which is the only safe answer it can give. Asserted in
             * `__tests__/recipeNutritionState.test.ts`.
             */
            reason: z.enum([
                'no_resolved_ingredients',
                'no_nutrient_data',
                'food_unavailable',
                'verification_disagreement',
                'verification_pending',
            ]),
        })
        .strict(),
]);

/** One recipe's nutrition state. */
export type RecipeNutritionState = z.infer<typeof recipeNutritionStateSchema>;

/**
 * The deferred-nutrition response: recipe id → state.
 *
 * ⛔ A recipe the caller may not read is OMITTED, never given a state. Emitting `unaccounted` for another
 * owner's recipe would confirm the id exists, and emitting `known` would leak the figure — so absence is
 * the authorization signal, and clients must treat a missing key as "not for you", not as an error.
 */
export const recipeNutritionResponseSchema = z
    .object({
        nutrition: z.record(z.string(), recipeNutritionStateSchema),
    })
    .strict();

/** The deferred-nutrition response body. */
export type RecipeNutritionResponse = z.infer<typeof recipeNutritionResponseSchema>;

export {
    /** `GET /api/v1/recipes` item + `Recipe` component — the recipe list/summary body. */
    recipeSchema,
    /** `GET /api/v1/recipes/{id}` + `RecipeDetail` component — the full recipe body. */
    recipeDetailSchema,
    /** The `PaginatedRecipes` envelope factory, shared by every paginated endpoint in this API. */
    paginatedResponseSchema,
};
