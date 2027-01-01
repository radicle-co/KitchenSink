/*
 * ⚠️ GENERATED FILE — DO NOT EDIT.
 *
 * Copied verbatim from the recipe service, which AUTHORS the wire contract. Edit the
 * source and regenerate: `npm run contract:generate --workspace=@kitchensink/recipe-service`.
 *
 * CI fails on any difference between this directory and a fresh regeneration, so a hand-edit here is
 * discarded rather than shipped.
 */
// Source: packages/services/recipe-service/src/recipes/parseJobs.schema.ts

/**
 * THE PARSE-JOB WIRE CONTRACT (plan U9, origin D9/R13) — authored beside `parseJobs.controller.ts` and
 * copied to `@kitchensink/schema-recipe` by `contract:generate` (ADR-0014).
 *
 * ## The three rules this contract carries
 *
 *  1. **Admission is `parseJobText.ts`'s** (`@kitchensink/recipe-core`). The `superRefine` splits with the
 *     SAME function the service stores with, so a request that validates is exactly the job that gets
 *     created — R17's digest guard presumes one answer to "what is a line".
 *  2. **Refusals are rejections, never truncations** (ADR-0024's over-cap rule): an over-long line names
 *     its index so the caller can fix THAT line; nothing is silently trimmed to fit.
 *  3. **Proposals may carry candidates, never a binding (R19, amended by ADR-0071).** The proposal wire shape
 *     is a PROJECTION of the worker's stored `ParsedLine`. Since ADR-0071 each proposed food also carries a
 *     `match`: the food recipe-service PROPOSES for it and up to five CANDIDATES, by id, with names food gave
 *     at read time. None of it is a binding: the reviewed draft still binds foods through ordinary
 *     `POST /recipes` (`by-food` admission re-validates every id), and nothing on this wire says a line IS
 *     bound. A wire field for a binding here would let the parse do what only the reviewed create may.
 *
 * ⚠️ `reviewReasons` is `string[]` on the wire ON PURPOSE: the reason taxonomy lives in
 * `@kitchensink/recipe-import-core` (`IngredientReviewReason`), which is NOT an admissible contract import
 * (the schema package admits only zod + the zod-only `@kitchensink/recipe-core` leaf — see
 * `contract/config.ts`). Clients treat reasons as opaque display keys with a fallback; enumerating them
 * here would be a second representation of that union, drifting the moment the pipeline adds one.
 */
import { z } from 'zod';
import {
    ingredientQuantitySchema,
    PARSE_JOB_LINE_MAX_CHARS,
    MAX_PARSE_JOB_LINES,
    PARSE_JOB_TEXT_MAX_CHARS,
    refuseParseJobLines,
    splitParseJobLines,
} from '@kitchensink/recipe-core';

// ── Requests ─────────────────────────────────────────────────────────────────────────────────────

/**
 * Body of `POST /api/v1/recipe-parse-jobs`: a pasted ingredient block.
 *
 * The outer `max` is the DERIVED text bound (never a third literal — see `PARSE_JOB_TEXT_MAX_CHARS`); the
 * `superRefine` applies the real per-line admission with the shared splitter.
 */
export const createParseJobRequestSchema = z
    .strictObject({
        /** The pasted text. Split on newlines; lines are trimmed and blank lines dropped. */
        text: z.string().min(1).max(PARSE_JOB_TEXT_MAX_CHARS),
    })
    .superRefine((body, ctx) => {
        for (const refusal of refuseParseJobLines(splitParseJobLines(body.text))) {
            ctx.addIssue({
                code: 'custom',
                path: ['text'],
                // ⚠️ Names the INDEX, never the line's content — this message reaches error envelopes and logs.
                message:
                    refusal.reason === 'line_too_long'
                        ? `line ${String(refusal.lineIndex)} exceeds ${String(PARSE_JOB_LINE_MAX_CHARS)} characters`
                        : refusal.reason === 'too_many_lines'
                          ? `too many lines (line ${String(refusal.lineIndex)} is past the cap)`
                          : 'no non-empty lines',
            });
        }
    });

export type CreateParseJobRequest = z.infer<typeof createParseJobRequestSchema>;

/** A line or food index within one recipe: a non-negative integer bounded by the parse job's own line cap. */
export const recipeLineIndexSchema = z
    .number()
    .int()
    .min(0)
    .max(MAX_PARSE_JOB_LINES - 1);

/** Body of `PATCH /api/v1/recipe-parse-jobs/{id}/lines/{lineIndex}`: the replacement line. */
export const editParseJobLineRequestSchema = z.strictObject({
    /** The corrected line. Trimmed before storing; whitespace-only is refused (an edit is not a delete). */
    sourceLine: z
        .string()
        .min(1)
        .max(PARSE_JOB_LINE_MAX_CHARS)
        .refine((line) => line.trim() !== '', { message: 'sourceLine is blank' }),
});

export type EditParseJobLineRequest = z.infer<typeof editParseJobLineRequestSchema>;

/**
 * Body of `POST /api/v1/recipe-parse-jobs/{id}/withdraw-lines`: the lines the cook chose to keep as written.
 *
 * Withdrawing takes a line out of the parse job so no engine is asked for it (plan 2026-10-15-011, open question 8).
 * The owner comes from the authenticated principal, never from this body. Indexes outside the job, or already
 * landed, are a no-op rather than an error, so a retry of the same request answers the same way.
 */
export const withdrawParseJobLinesRequestSchema = z.strictObject({
    /** Zero-based line positions. At most one job's worth; duplicates are collapsed by the service. */
    lineIndexes: z.array(recipeLineIndexSchema).min(1).max(MAX_PARSE_JOB_LINES),
});

export type WithdrawParseJobLinesRequest = z.infer<typeof withdrawParseJobLinesRequestSchema>;

// ── Responses ────────────────────────────────────────────────────────────────────────────────────

/** Job lifecycle. `expired` is the TTL sweep's terminal state; `partial` means some lines are retryable. */
export const parseJobStatusSchema = z.enum(['running', 'partial', 'complete', 'expired']);

export type ParseJobStatus = z.infer<typeof parseJobStatusSchema>;

/**
 * Per-line lifecycle. `unparseable` is terminal (R6: the validator loop exhausted); `failed_retryable` is not.
 * `withdrawn` is terminal too: the cook kept the line as written, so no engine will be asked for it.
 *
 * ⛔ Installed clients parse this enum strictly. Only a client that withdraws a line can cause one to be served, so
 * the break is confined to a cook polling the same job from an older build on a second device (recorded in the
 * plan, open question 8).
 */
export const parseJobLineStatusSchema = z.enum(['pending', 'parsed', 'unparseable', 'failed_retryable', 'withdrawn']);

export type ParseJobLineStatus = z.infer<typeof parseJobLineStatusSchema>;

/**
 * A proposal's state (ADR-0071), derived on the server by `matchStateOf` so web and mobile agree.
 *
 * ⛔ A ONE-WAY DOOR: installed clients parse this enum strictly, so a new state is a breaking change. New facts
 * become new fields or new `reason` keys instead.
 */
export const parseProposalMatchStateSchema = z.enum(['checking', 'confident', 'default', 'needsChoice', 'noMatch']);

export type ParseProposalMatchState = z.infer<typeof parseProposalMatchStateSchema>;

/** A food the cook may choose, as food named it on this read. Loose, like every response component. */
export const parseProposalCandidateSchema = z.object({
    kind: z.enum(['root', 'variant']),
    /** The food id — a root's, or a variant's — at the live end food answered. */
    id: z.string().min(1),
    /** Food's name for it on this read (a variant names its parts). */
    name: z.string().min(1),
    /** Whether it is the seeded default for the phrase. The UI may SHOW it first, never select it. */
    isDefault: z.boolean(),
});

export type ParseProposalCandidate = z.infer<typeof parseProposalCandidateSchema>;

/**
 * What recipe-service matched one proposed food to (ADR-0071) — a PROPOSAL and its candidates, never a binding.
 *
 * Nothing here is preselected for the cook: `proposed` is what the server proposes, and the client binds it only in the
 * states the rulings allow (`confident`). A late verdict never replaces a pick the cook made; that is the client's
 * rule, and the server only derives the state.
 */
export const parseProposalMatchSchema = z.object({
    state: parseProposalMatchStateSchema,
    /** Why the food is in this state — an opaque key the clients localize (`matchState.ts`'s `MatchReason`). */
    reason: z.string().min(1),
    /**
     * The proposed food, set ONLY in `checking` and `confident`; `null` in every other state (`matchState.ts`'s
     * `proposalShownIn`). A default, or a proposal the review contradicted or abstained on, is never shown here: it stays
     * one of the `candidates`.
     */
    proposed: z
        .object({ kind: z.enum(['root', 'variant']), id: z.string().min(1), name: z.string().min(1) })
        .nullable(),
    /**
     * The foods the cook may choose from: a default first when one applies, then food's order.
     *
     * ⛔ NO `max` here, deliberately: the server keeps at most five (the table's CHECK and `MAX_MATCH_CANDIDATES`), and a
     * bound on the RESPONSE would make every installed client discard the whole view the day the server raised it.
     */
    candidates: z.array(parseProposalCandidateSchema),
    /** A note that rides beside the state without changing it (`reviewDisagreed`) — an opaque key. */
    reviewNote: z.string().min(1).optional(),
    /**
     * When the AI check comes back, as an ISO 8601 instant: the end of the spend period in which the ceiling refused
     * the review (ADR-0024 §3). Present ONLY with the reason `reviewBudgetSpent`; the paste notice ("the check comes
     * back on {date}") reads it. Additive and optional, so a client that predates it ignores it.
     */
    reviewResetsAt: z.string().min(1).optional(),
});

export type ParseProposalMatch = z.infer<typeof parseProposalMatchSchema>;

/**
 * One food the parse proposes — a NAME, and since ADR-0071 the server's MATCH for it: a proposal and candidates,
 * never a binding (R19 as amended; `parseJobs.schema.test.ts` pins both key sets, so a binding cannot appear un-argued).
 *
 * ⚠️ LOOSE, like every response component (GR-017 §17-c's default): a client must tolerate a field a newer
 * server adds, so response strictness is reserved for the argued exemptions (`RecipeNutritionResponse`).
 * What keeps internals off the wire is the SERVICE's projection (`projectProposal` builds the body field
 * by field), not rejection at the client.
 */
export const parseProposalFoodSchema = z.object({
    /** The food's identity in the source's own words (KTD-11b: adjectives stay in the name). */
    name: z.string().min(1),
    /** What is done TO the food (`chopped`, `boiling`), or `null` when the line says nothing. */
    prep: z.string().nullable(),
    /**
     * Whether the line shows the cook's own words for this food (`written`) or the app's food name (`food`), as the model
     * answered (ADR-0026 §11, owner ruling 2026-11-08). `null` when no parse answered: the CRF alone, a refusal, a spent
     * ceiling, or a row from before the answer existed. The line then shows its food's name.
     *
     * ⚠️ OPTIONAL as well as nullable, for the reason `match` is: a server older than this field sends no key, and a client
     * reads that exactly as `null`. The server sends the key on every proposed food.
     */
    display: z.enum(['written', 'food']).nullable().optional(),
    /**
     * The server's match for this food (ADR-0071), or `null` before it has one: the line is not matched yet, or food
     * could not be asked for names on this read. The client asks for matches when newly parsed lines appear.
     *
     * ⚠️ OPTIONAL as well as nullable, for one reason: a server older than ADR-0071 sends no key at all, and a client
     * reads that exactly as `null`. The server sends the key on every proposed food.
     */
    match: parseProposalMatchSchema.nullable().optional(),
});

export type ParseProposalFood = z.infer<typeof parseProposalFoodSchema>;

/** The parsed proposal for one line — the wire PROJECTION of the worker's stored `ParsedLine`. Loose (see above). */
export const parseProposalSchema = z.object({
    /** The submitted line, byte-identical (HAZ-041). */
    raw: z.string(),
    /** How much the line calls for — recipe-core's one quantity union; `absent` is never a fabricated 1. */
    quantity: ingredientQuantitySchema,
    /** The canonicalised unit, or `null` when the line states none. */
    unit: z.string().nullable(),
    /** The measure phrase exactly as the source stated it (`"a handful"`), or `null`. */
    statedMeasure: z.string().nullable(),
    /** Every food the line named, in order. May be empty (a heading is a fact, not a failure). */
    foods: z.array(parseProposalFoodSchema),
    /** Why the line still wants a human's eye — opaque keys (see the module docstring). Empty = clean. */
    reviewReasons: z.array(z.string()),
});

export type ParseProposal = z.infer<typeof parseProposalSchema>;

/**
 * What a PENDING line is doing — computed at read time by `lineProgressOf` (`domain/lineProgress.ts`, plan
 * 2026-10-15-011) from the claim facts the worker already records. Every phase is inferred, none is stored.
 *
 * ⛔ A ONE-WAY DOOR: installed clients parse this enum strictly, so a new phase is a breaking change. New facts go on
 * {@link parseJobLineProgressSchema} as fields instead.
 */
export const parseJobLinePhaseSchema = z.enum(['queued', 'reading', 'retrying', 'delayed', 'stalled']);

export type ParseJobLinePhase = z.infer<typeof parseJobLinePhaseSchema>;

/** A pending line's progress. An object, so a later fact is an additive field. Loose, like every response component. */
export const parseJobLineProgressSchema = z.object({
    phase: parseJobLinePhaseSchema,
});

export type ParseJobLineProgress = z.infer<typeof parseJobLineProgressSchema>;

/** One line of a job view. Loose, like every response component. */
export const parseJobLineSchema = z.object({
    /** The line's position within the job — with the job id, its identity. */
    lineIndex: z.number().int().min(0),
    /** The stored line (trimmed at admission; edits replace it and re-drive the parse). */
    sourceLine: z.string(),
    status: parseJobLineStatusSchema,
    /** The proposal, once one landed — `null` while pending/retryable, and for an exhausted line's absence of foods see `reviewReasons`. */
    proposal: parseProposalSchema.nullable(),
    /**
     * What the line is doing while `pending`; `null` for every other status. REQUIRED, so a server older than this
     * contract fails the client's parse instead of reading as a line doing nothing.
     */
    progress: parseJobLineProgressSchema.nullable(),
});

export type ParseJobLineView = z.infer<typeof parseJobLineSchema>;

/** The job view `POST` answers with (202) and `GET` polls. Loose, like every response component. */
export const parseJobResponseSchema = z.object({
    id: z.uuid(),
    status: parseJobStatusSchema,
    createdAt: z.iso.datetime(),
    /** When the TTL sweep will expire the job if abandoned. */
    expiresAt: z.iso.datetime(),
    /** Every submitted line, in submission order. */
    lines: z.array(parseJobLineSchema),
});

export type ParseJobResponse = z.infer<typeof parseJobResponseSchema>;
