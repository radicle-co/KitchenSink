/*
 * ⚠️ GENERATED FILE — DO NOT EDIT.
 *
 * Copied verbatim from the recipe service, which AUTHORS the wire contract. Edit the
 * source and regenerate: `npm run contract:generate --workspace=@kitchensink/recipe-service`.
 *
 * CI fails on any difference between this directory and a fresh regeneration, so a hand-edit here is
 * discarded rather than shipped.
 */
// Source: packages/services/recipe-service/src/recipes/publicVersion.schema.ts

/**
 * THE PUBLIC-VERSION WIRE CONTRACT (003B) — authored here and copied to `@kitchensink/schema-recipe` by
 * `contract:generate` (ADR-0014). The states, paths and rules are stated in
 * `specs/003B-public-rewrite/contracts/publicVersion.api.md`.
 *
 * It sits in `src/recipes/` because a `*.schema.ts` may import only zod, the allowlisted leaf packages and a flat
 * `./x.schema.js` sibling.
 *
 * ## The rules this contract carries
 *
 *  1. **Requests are strict, responses are loose** (GR-017 §17-c).
 *  2. **A newer server must not break an older app** on what the item view and the job read carry: an offer or a
 *     classification with a new word reads as ABSENT, and a job state as `unrecognised`. A broken KNOWN value still
 *     fails, so a server fault is not swallowed.
 *  3. **The public text holds no source text.** A public line has no group label, and only the owner reads their own words
 *     (`yourCopy`, `leftOut`, `unreadLines`).
 *  4. **A refusal is the service's one error form**, `{ code, message, details? }`.
 */
import { z } from 'zod';
import {
    publicVersionJobStateViewSchema,
    publicVersionJobViewSchema,
    recipeIngredientViewSchema,
    recipeSchema,
    recipeStepInstructionSchema,
    recipeTitleSchema,
    MAX_PARSE_JOB_LINES,
    PUBLIC_VERSION_JOB_REFUSALS,
    PUBLIC_VERSION_JOB_STATES,
} from '@kitchensink/recipe-core';

import { editParseJobLineRequestSchema } from './parseJobs.schema.js';

/** A line or food index within one recipe: a non-negative integer bounded by the parse job's own line cap. */
export const recipeLineIndexSchema = z
    .number()
    .int()
    .min(0)
    .max(MAX_PARSE_JOB_LINES - 1);

/** A pasted line of the cook and its place among the pasted lines, so two equal lines stay two. */
const placedLineSchema = z.object({ place: recipeLineIndexSchema, text: z.string() });

/** Whether an object holds, under a listed key, a word that its list does not have. Pure. */
const holdsNewWord = (value: unknown, words: ReadonlyMap<string, readonly string[]>): boolean =>
    typeof value === 'object' &&
    value !== null &&
    Object.entries(value).some(([key, word]) => typeof word === 'string' && words.get(key)?.includes(word) === false);

/** Whether a value is a word that a closed list does not have. Pure. */
const isNewWord = (value: unknown, words: readonly string[]): boolean =>
    typeof value === 'string' && !words.includes(value);

/** A word of a closed list as a response reads it: absent when a newer server's, so the rest of the answer stands. */
const wordOrAbsent = <const Words extends readonly [string, ...string[]]>(words: Words) =>
    z.preprocess((value) => (isNewWord(value, words) ? undefined : value), z.enum(words).optional()).optional();

// ── The offer ────────────────────────────────────────────────────────────────────────────────────

const OFFER_CREDITS = ['free', 'paid'] as const;
const PRIVATE_ONLY_REASONS = [
    'paidRecent',
    'paidSignature',
    'publisherOptOut',
    'aiOptOut',
    'budget',
    'noSteps',
    'noSourceAddress',
    'languageUnsupported',
    'languageUncertain',
    'switchOff',
] as const;
const DEAD_END_REASONS = ['paid', 'noWrite'] as const;
const PUBLIC_PAGE_STATUSES = ['published', 'writing', 'inReview'] as const;

const offerCreditSchema = z.enum(OFFER_CREDITS);

const choiceOfferSchema = z.object({ kind: z.literal('choice'), credit: offerCreditSchema });

const privateOnlyOfferSchema = z
    .object({
        kind: z.literal('privateOnly'),
        reason: z.enum(PRIVATE_ONLY_REASONS),
        /** The day the hold on a recent paid page ends, when it is known. */
        holdEndsOn: z.iso.date().optional(),
    })
    .refine((offer) => offer.holdEndsOn === undefined || offer.reason === 'paidRecent', {
        message: 'holdEndsOn is only for paidRecent',
        path: ['holdEndsOn'],
    });

/** One public version exists per source page. `recipeId` is `null` until a recipe exists. */
const publicExistsOfferSchema = z.object({
    kind: z.literal('publicExists'),
    status: z.enum(PUBLIC_PAGE_STATUSES),
    recipeId: z.uuid().nullable(),
});

/** What the server offers for one imported recipe. The server computes it; a client renders it and never derives it. */
export const publicVersionOfferSchema = z.discriminatedUnion('kind', [
    choiceOfferSchema,
    privateOnlyOfferSchema,
    publicExistsOfferSchema,
    z.object({ kind: z.literal('publicOnly'), credit: offerCreditSchema }),
    z.object({ kind: z.literal('deadEnd'), reason: z.enum(DEAD_END_REASONS) }),
]);

export type PublicVersionOffer = z.infer<typeof publicVersionOfferSchema>;

/** The words of an offer, by the key that holds them. */
const OFFER_WORDS = new Map<string, readonly string[]>([
    ['kind', publicVersionOfferSchema.options.map((option) => option.shape.kind.value)],
    ['status', PUBLIC_PAGE_STATUSES],
    ['credit', OFFER_CREDITS],
]);

/** Whether an offer holds a word this contract does not know. Each kind has its own list of reasons. Pure. */
const isNewOffer = (value: unknown): boolean => {
    const isDeadEnd = typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'deadEnd';

    return holdsNewWord(
        value,
        new Map([...OFFER_WORDS, ['reason', isDeadEnd ? DEAD_END_REASONS : PRIVATE_ONLY_REASONS]]),
    );
};

/** The offer as a view reads it: absent when a newer server's word is in it, so no choice is shown. */
export const publicVersionOfferViewSchema = z
    .preprocess((value) => (isNewOffer(value) ? undefined : value), publicVersionOfferSchema.optional())
    .optional();

/** The offer of the later route. A private copy already holds its slot, so it has no `publicOnly` and no `deadEnd`. */
export const laterPublicVersionOfferSchema = z.discriminatedUnion('kind', [
    choiceOfferSchema,
    privateOnlyOfferSchema,
    publicExistsOfferSchema,
]);

export type LaterPublicVersionOffer = z.infer<typeof laterPublicVersionOfferSchema>;

/** `GET /api/v1/recipes/{recipeId}/public-version/offer`. */
export const publicVersionOfferResponseSchema = z.object({ offer: laterPublicVersionOfferSchema });

export type PublicVersionOfferResponse = z.infer<typeof publicVersionOfferResponseSchema>;

/** The offer the client showed, cut down to the two kinds a cook can start or publish from. */
export const shownPublicVersionOfferSchema = z.strictObject({
    kind: z.enum(['choice', 'publicOnly']),
    credit: offerCreditSchema,
});

export type ShownPublicVersionOffer = z.infer<typeof shownPublicVersionOfferSchema>;

// ── The import item view ─────────────────────────────────────────────────────────────────────────

const SOURCE_CLASSIFICATIONS = ['open', 'thirdParty', 'paid'] as const;

/** Where an imported item came from, as its view reads it: absent when the classification is a newer server's. */
export const publicVersionSourceViewSchema = z
    .preprocess(
        (value) => (holdsNewWord(value, new Map([['classification', SOURCE_CLASSIFICATIONS]])) ? undefined : value),
        z.object({ classification: z.enum(SOURCE_CLASSIFICATIONS), domain: z.string().nullable() }).optional(),
    )
    .optional();

/** The lines of an item that could not be read, for its owner. */
export const unreadLinesSchema = z.array(placedLineSchema);

// ── The requests ─────────────────────────────────────────────────────────────────────────────────

/** The places of the unread lines the cook chose to leave out, each once. */
const leaveOutSchema = z
    .array(recipeLineIndexSchema)
    .max(MAX_PARSE_JOB_LINES)
    .refine((places) => new Set(places).size === places.length, { message: 'a place is named once' })
    .optional();

/** `POST /api/v1/import/{importId}/items/{ordinal}/public-version`. */
export const startPublicVersionRequestSchema = z.strictObject({
    choice: z.enum(['public', 'both']),
    shownOffer: shownPublicVersionOfferSchema,
    leaveOut: leaveOutSchema,
});

export type StartPublicVersionRequest = z.infer<typeof startPublicVersionRequestSchema>;

/** `POST /api/v1/recipes/{recipeId}/public-version`, the later route: a private copy, so no choice. */
export const startLaterPublicVersionRequestSchema = z.strictObject({
    shownOffer: shownPublicVersionOfferSchema.extend({ kind: z.literal('choice') }),
    leaveOut: leaveOutSchema,
});

export type StartLaterPublicVersionRequest = z.infer<typeof startLaterPublicVersionRequestSchema>;

/** `POST /api/v1/public-version-jobs/{jobId}/publish`: the cook's edited version and the version it was read at. */
export const publishPublicVersionRequestSchema = z.strictObject({
    title: recipeTitleSchema,
    steps: z.array(z.strictObject({ text: recipeStepInstructionSchema })),
    shownOffer: shownPublicVersionOfferSchema,
    shownVersion: z.string().min(1),
});

export type PublishPublicVersionRequest = z.infer<typeof publishPublicVersionRequestSchema>;

/** Every character that ends a line. A corrected line is one line. */
const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u;

/** `PUT /api/v1/import/{importId}/items/{ordinal}/lines/{place}`: the corrected text of one unread line. */
export const correctImportLineRequestSchema = z.strictObject({
    text: editParseJobLineRequestSchema.shape.sourceLine.refine((line) => !LINE_BREAK.test(line), {
        message: 'text is one line',
    }),
});

export type CorrectImportLineRequest = z.infer<typeof correctImportLineRequestSchema>;

// ── The job ──────────────────────────────────────────────────────────────────────────────────────

/** `202` of both Start routes. */
export const startPublicVersionResponseSchema = publicVersionJobViewSchema;

export type StartPublicVersionResponse = z.infer<typeof startPublicVersionResponseSchema>;

/** The answer of retry and cancel: the job's state after the call. */
export const publicVersionStateResponseSchema = z.object({ state: publicVersionJobStateViewSchema });

export type PublicVersionStateResponse = z.infer<typeof publicVersionStateResponseSchema>;

/** The answer of publish and keepPrivate. */
export const publicVersionRecipeResponseSchema = z.object({ recipeId: z.uuid() });

export type PublicVersionRecipeResponse = z.infer<typeof publicVersionRecipeResponseSchema>;

/**
 * One public ingredient line. `name` may be absent while the amount stays. `displayText` is only the food's words as the
 * cook is shown them, never a whole source line, and there is no group label.
 */
const publicLineSchema = recipeIngredientViewSchema.pick({
    name: true,
    quantity: true,
    unit: true,
    displayText: true,
    note: true,
    preparation: true,
});

const stepTextSchema = z.object({ text: z.string() });

/** The public version as Publish would write it. It holds no source text. */
const publicOutputSchema = z.object({
    /** Empty when no title could be built; the cook then writes one. */
    title: z.string(),
    steps: z.array(stepTextSchema),
    ingredients: z.array(publicLineSchema),
    servings: recipeSchema.shape.servings.nullable(),
    prepTimeMinutes: recipeSchema.shape.prepTimeMinutes.nullable(),
    cookTimeMinutes: recipeSchema.shape.cookTimeMinutes.nullable(),
    totalTimeMinutes: recipeSchema.shape.totalTimeMinutes.nullable(),
});

/** The cook's own words beside the public version: `lines[i]` is the line behind `output.ingredients[i]`. */
const yourCopySchema = z.object({
    steps: z.array(stepTextSchema),
    lines: z.array(placedLineSchema.nullable()),
});

const jobFacts = {
    attempts: z.number().int().nonnegative(),
    refusal: wordOrAbsent(PUBLIC_VERSION_JOB_REFUSALS),
};

/** What only a `ready` job carries. A job in another state that sends one is a server fault. */
const noText = {
    output: z.never().optional(),
    leftOut: z.never().optional(),
    shownVersion: z.never().optional(),
    yourCopy: z.never().optional(),
};

const readyJobSchema = z
    .object({
        state: z.literal('ready'),
        ...jobFacts,
        output: publicOutputSchema,
        /** The lines the cook left out, in their own words; empty when none. */
        leftOut: z.array(placedLineSchema),
        /** Goes back with Publish, so a recipe that changed since this read is not published. */
        shownVersion: z.string().min(1),
        /** Absent when the private copy it came from is gone. */
        yourCopy: yourCopySchema.optional(),
    })
    .refine((job) => job.yourCopy === undefined || job.yourCopy.lines.length === job.output.ingredients.length, {
        message: 'yourCopy has one entry for each public line',
        path: ['yourCopy', 'lines'],
    });

const jobSchema = z.discriminatedUnion('state', [
    readyJobSchema,
    z.object({ state: z.enum(PUBLIC_VERSION_JOB_STATES).exclude(['ready']), ...jobFacts, ...noText }),
    z.object({ state: z.literal('unrecognised'), ...jobFacts }),
]);

/** Whether a job's state is one this contract does not know. Pure. */
const hasNewState = (value: unknown): value is object =>
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    isNewWord(value.state, PUBLIC_VERSION_JOB_STATES);

/** `GET /api/v1/public-version-jobs/{jobId}`. A newer state reads as `unrecognised`, and its text is dropped. */
export const publicVersionJobResponseSchema = z.preprocess(
    (value) => (hasNewState(value) ? { ...value, state: 'unrecognised' } : value),
    jobSchema,
);

export type PublicVersionJobResponse = z.infer<typeof publicVersionJobResponseSchema>;

// ── The refusals ─────────────────────────────────────────────────────────────────────────────────

const message = z.string();

const UNSAFE_REASONS = ['mixedScripts', 'lookAlike', 'direction'] as const;

/** Where the refused word stands. The word rule reads the title and the steps only. */
const unsafeFieldSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('title') }),
    z.object({ kind: z.literal('step'), index: z.number().int().nonnegative() }),
]);

const UNSAFE_FIELD_KINDS = new Map([['kind', unsafeFieldSchema.options.map((option) => option.shape.kind.value)]]);

/**
 * The refusals of the public-version routes. A route's codes join the published error list with the route. `reason` and
 * `field` of a refused word read as absent when a newer server's, so the word is still shown.
 */
export const publicVersionRefusalSchema = z.discriminatedUnion('code', [
    z.object({
        code: z.enum([
            'ATTEMPTS_USED',
            'ITEM_NOT_READY',
            'ITEM_NOT_PASTE',
            'IMPORT_AUTHORED_HAS_NO_CHOICE',
            'TOO_SIMILAR',
            'CHECK_UNAVAILABLE',
            'PRIVATE_COPY_CHANGED',
            'LINES_CHANGED',
            'AGE_CONFIRM_NEEDED',
            'NOT_RETRYABLE',
            'NOT_KEEPABLE',
        ]),
        message,
    }),
    z.object({ code: z.literal('ITEM_SAVED'), message, details: z.object({ recipeId: z.uuid() }) }),
    z.object({
        code: z.literal('PUBLIC_VERSION_EXISTS'),
        message,
        details: z.object({ recipeId: z.uuid().nullable() }),
    }),
    z.object({
        code: z.literal('OFFER_CHANGED'),
        message,
        details: z.object({ offer: publicVersionOfferViewSchema }),
    }),
    z.object({
        code: z.literal('FACT_FLAGS'),
        message,
        details: z.object({
            flags: z.array(
                z.object({
                    kind: wordOrAbsent(['step', 'allergen', 'factAdded']),
                    line: z.string().optional(),
                    ingredient: z.string().optional(),
                }),
            ),
        }),
    }),
    z.object({ code: z.literal('LINES_UNREAD'), message, details: z.object({ lines: unreadLinesSchema }) }),
    z.object({
        code: z.literal('UNSAFE_CHARACTERS'),
        message,
        details: z.object({
            reason: wordOrAbsent(UNSAFE_REASONS),
            /** Without its direction sign, so it can be empty. */
            word: z.string(),
            field: z
                .preprocess(
                    (value) => (holdsNewWord(value, UNSAFE_FIELD_KINDS) ? undefined : value),
                    unsafeFieldSchema.optional(),
                )
                .optional(),
        }),
    }),
]);

export type PublicVersionRefusal = z.infer<typeof publicVersionRefusalSchema>;
