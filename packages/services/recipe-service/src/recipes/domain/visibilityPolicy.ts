/**
 * T048 — the pure C-004 visibility-policy evaluator.
 *
 * The single source of truth for "may this recipe hold this visibility?", driven ONLY by its inputs
 * (`sourceType`, `isPremium`, `hasAvailablePrivateSlot`, `requested`) — no DB, no principal,
 * no I/O — so it is trivially testable and reused unchanged by create, update, clone-default, and the set-visibility
 * endpoint.
 *
 * C-004 matrix (amended 2026-10-26 by ADR-0073, and by ADR-0077 section 6 for `imported_public`):
 * - requested `public`:  ALLOW for `user_created` + `imported_public`; DENY for `imported_physical` +
 *   `imported_paid` (both are private-only; `imported_paid` may NEVER be public), and for a web copy
 *   (`imported_public` with the `public_web` source kind, ADR-0089), which is private-only too.
 * - requested `private`:
 *     - `user_created`     → ALLOW iff `isPremium` OR `hasAvailablePrivateSlot`
 *     - `imported_public`  → ALLOW iff `isPremium` OR `hasAvailablePrivateSlot` (owner ruling 2026-10-29: any cook, using a slot)
 *     - `imported_physical`→ ALLOW iff `isPremium` OR `hasAvailablePrivateSlot`
 *     - `imported_paid`    → ALLOW iff `isPremium` OR `hasAvailablePrivateSlot`
 *
 * `hasAvailablePrivateSlot` is REQUIRED so that every call site is a compile error until it decides what the fact is
 * (with a default, a site could keep the old behaviour and nobody would notice). The fact is only trustworthy when
 * the CALLER resolved it under the per-user lock, in the same transaction as the write (`privateSlots.dal.ts`); this
 * module cannot tell, which is why it is documented here and enforced by the service. A caller for which no slot can
 * matter (a public request, Premium) passes `true`: no slot is needed, so none is lacking.
 *
 * Premium lapse: this gates the *transition to* private, never existing state — a currently-private
 * recipe is never force-flipped; a lapsed (free) user simply cannot set NEW recipes to private until they are
 * back under the limit (ADR-0073 section 4).
 *
 * ADR-0040 — TEST-PRINCIPAL CONTAINMENT is composed in FRONT of the matrix: a contained test principal (a signed
 * test-pool member on an enforcing stage) is denied every `public` request before C-004 is consulted, and its
 * `private` requests fall through to the matrix unchanged. The containment question itself is answered by
 * `evaluateContainment`, never re-derived here. `principalKind` and `containment` are REQUIRED inputs so every call
 * site had to decide what a test principal means to it.
 */
import {
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
    privateRuleOf,
    type RecipeSourceKind,
} from '@kitchensink/recipe-core';
import { Origin, type OriginValue } from '@kitchensink/recipe-core/recipe-state';

import type { HeldSave } from '../recipes.schema.js';
import { evaluateContainment, isContained, type ContainmentSubject } from '../../common/containmentPolicy.js';

/** The complete input to a C-004 visibility decision. */
export interface VisibilityPolicyInput extends ContainmentSubject {
    /** The recipe's provenance classification. */
    readonly sourceType: RecipeSourceType;
    /**
     * What the cook said the source is, or `null` (ADR-0089). REQUIRED, never defaulted: a web copy carries the same
     * `imported_public` label as the curator's public-domain text, and only the kind says which this is, so a call site that
     * forgot it would silently judge a web copy as public-domain text.
     */
    readonly sourceKind: RecipeSourceKind | null;
    /** Whether the acting principal currently holds the premium entitlement. */
    readonly isPremium: boolean;
    /** The visibility the caller is requesting the recipe transition to. */
    readonly requested: RecipeVisibility;
    /**
     * Whether the cook may hold one more private recipe: their live private count, read under the per-user lock in the
     * write's own transaction, is below their limit (ADR-0073). REQUIRED, never defaulted. Consulted only where a slot
     * can matter (a free cook's request for private); `true` where
     * none is needed.
     */
    readonly hasAvailablePrivateSlot: boolean;
    /**
     * Whether a third-party source was EVER stated for the recipe (`sourceConflictOf`, recipe-core: the ONE seam the
     * feature-020 hold replaces). REQUIRED, never defaulted, so a call site that forgot it is a compile error. It refuses a
     * request for Public only; Private is never refused by it. The caller reads the evidence in the write's own transaction.
     */
    readonly sourceConflict: boolean;
    /**
     * Whether the cook said this recipe is another person's (`fromPersonOf`, recipe-core). REQUIRED, never defaulted. It
     * refuses a request for Public only; Private is never refused by it. It is a stored fact, so it holds at every route to
     * Public, not only the request that stated it.
     */
    readonly fromPerson: boolean;
    /**
     * Whether a staff correction holds the recipe off Public (`recipes.source_correction_hold`, migration 0092, ADR-0100).
     * REQUIRED, never defaulted. It refuses a request for Public only. It is a stored fact, so it holds at every route to Public.
     */
    readonly sourceCorrected: boolean;
    /** Whether {@link copyGuard} holds the recipe off Public. REQUIRED. It refuses a request for Public only. */
    readonly publicVersionCopy: boolean;
}

/** What {@link copyGuard} reads of a stored recipe. */
export interface CopyFacts {
    readonly origin: OriginValue;
    /** The source record the text derives from (`recipes.source_record_id`), or `null`. */
    readonly sourceRecordId: string | null;
}

/** The facts of a recipe that is only being created: it derives from no source record. */
export const NOT_A_COPY: CopyFacts = { origin: Origin.ORIGIN_UNSTATED, sourceRecordId: null };

/**
 * Whether a recipe is a copy of a public version, which stays private: it has a source record and is not the public version
 * Commise wrote. The clone link is not asked, because it can be emptied. Pure.
 *
 * @param recipe - The stored origin and source record.
 * @returns `true` when Public must be refused.
 */
export function copyGuard(recipe: CopyFacts): boolean {
    return recipe.sourceRecordId !== null && recipe.origin !== Origin.ORIGIN_COMMISE_WRITTEN;
}

/**
 * The outcome of a visibility decision: allowed, or denied for one of the reasons a caller must answer differently.
 *
 * - `policy` — C-004 refuses the transition (→ `400 INVALID_VISIBILITY`);
 * - `publicVersionCopy` — a copy of a public version stays private (→ `400 INVALID_VISIBILITY`,
 *   `details.reason: 'REFUSAL_PUBLIC_VERSION_COPY'`);
 * - `contained` — ADR-0040 refuses a contained test principal's publish (→ `403 TEST_PRINCIPAL_CONTAINED`);
 * - `privateSlots` — ADR-0073: a free cook has no private slot left (→ `403 PRIVATE_SLOTS_FULL`, with `used` and
 *   `limit`, which the caller holds and this pure module does not);
 * - `sourceConflict` — a third-party source was once stated for the recipe, so it may not be Public (→ the same
 *   `400 INVALID_VISIBILITY`, told apart by `details.reason: 'SOURCE_CONFLICT'`);
 * - `fromPerson` — the cook said the recipe is another person's, so it may not be public (→ the same `400`,
 *   `details.reason: 'FROM_PERSON_PRIVATE_ONLY'`);
 * - `sourceCorrected` — a staff correction holds the recipe off Public (→ the same `400`, `details.reason: 'SOURCE_CORRECTED'`);
 * - `statementRequired` — the cook has not said "I wrote this" for a recipe whose content was pasted or that has evidence, so it
 *   may not be left published and Public (→ the same `400`, `details.reason: 'STATEMENT_REQUIRED'`). It is a SEPARATE rule from
 *   `sourceConflict` on purpose: the feature-020 hold replaces that one and not this.
 *
 * All carry a human-readable reason, surfaced as the error message.
 */
export type VisibilityDecision =
    | { readonly allowed: true; readonly reason: string }
    | {
          readonly allowed: false;
          readonly denial:
              | 'policy'
              | 'contained'
              | 'publicVersionCopy'
              | 'privateSlots'
              | 'sourceConflict'
              | 'fromPerson'
              | 'sourceCorrected'
              | 'statementRequired';
          readonly reason: string;
      };

/** A refusal of Public: a decision that is not an allow. */
type Refusal = Extract<VisibilityDecision, { readonly allowed: false }>;

/** Build an allow decision. Pure. */
function allow(reason: string): VisibilityDecision {
    return { allowed: true, reason };
}

/** Build a C-004 deny decision for a private-only label. Pure. */
function denyPrivateOnly(sourceType: RecipeSourceType): Refusal {
    return { allowed: false, denial: 'policy', reason: privateOnlyReason(sourceType) };
}

/** Build a slot-exhaustion deny decision (ADR-0073). Pure. */
function denyNoSlot(reason: string): VisibilityDecision {
    return { allowed: false, denial: 'privateSlots', reason };
}

/** Build the copy guard's deny decision. Pure. */
function denyPublicVersionCopy(): Refusal {
    return { allowed: false, denial: 'publicVersionCopy', reason: 'A copy of a public version stays private.' };
}

/** Build an evidence-rule deny decision. Pure. */
function denySourceConflict(): Refusal {
    return {
        allowed: false,
        denial: 'sourceConflict',
        reason: 'A source other than the cook was stated for this recipe, so it may not be made public.',
    };
}

/** Build a "from another person" deny decision. Pure. */
function denyFromPerson(): Refusal {
    return {
        allowed: false,
        denial: 'fromPerson',
        reason: 'A recipe from another person stays private.',
    };
}

/** Build the staff-correction hold's deny decision. Pure. */
function denySourceCorrected(): Refusal {
    return {
        allowed: false,
        denial: 'sourceCorrected',
        reason: 'A recipe whose source Commise corrected stays private.',
    };
}

/** Build a statement-rule deny decision. Pure. */
function denyStatementRequired(): Refusal {
    return {
        allowed: false,
        denial: 'statementRequired',
        reason: 'Say where this recipe is from before making it public: that you wrote it, or its source.',
    };
}

/** Why a private-only recipe may not be public. The only `imported_public` that is private-only is a web copy (ADR-0089). */
function privateOnlyReason(sourceType: RecipeSourceType): string {
    switch (sourceType) {
        case RecipeSourceType.IMPORTED_PAID:
            return 'An imported paid recipe is private-only and may never be made public.';
        case RecipeSourceType.IMPORTED_PUBLIC:
            // A full copy of a web page is private (ADR-0077 section 3), and a card for it is not built: fail closed.
            return 'A recipe copied from a web page is private-only and may not be made public.';
        case RecipeSourceType.IMPORTED_PHYSICAL:
        case RecipeSourceType.USER_CREATED:
            return 'An imported physical-book recipe is private-only and may not be made public.';
    }
}

/**
 * The refusals of Public that BOTH policies ask, in the one order: containment (a contained test principal never publishes,
 * ADR-0040), the copy guard, the private-only label, the evidence rule (`sourceConflict`, the feature-020 seam), then "from another person".
 * `evaluateVisibility` judges a requested move with them and `evaluatePublishedState` judges the result with them, so neither
 * can order them differently. The statement rule is NOT here: it refuses only a recipe left published and public, and it
 * survives the feature-020 hold. Pure.
 *
 * @param input - The caller's containment, the label and kind, and the two evidence-derived facts.
 * @returns The first refusal, or `undefined` when none holds.
 */
function publicRefusalOf(
    input: ContainmentSubject & {
        readonly sourceType: RecipeSourceType;
        readonly sourceKind: RecipeSourceKind | null;
        readonly sourceConflict: boolean;
        readonly fromPerson: boolean;
        readonly sourceCorrected: boolean;
        readonly publicVersionCopy: boolean;
    },
): Refusal | undefined {
    const containment = evaluateContainment({
        principalKind: input.principalKind,
        containment: input.containment,
        action: 'publish',
    });

    if (!containment.allowed) {
        return { allowed: false, denial: 'contained', reason: containment.reason };
    }

    if (input.publicVersionCopy) {
        return denyPublicVersionCopy();
    }

    if (privateRuleOf(input.sourceType, input.sourceKind) === 'privateOnly') {
        return denyPrivateOnly(input.sourceType);
    }

    if (input.sourceConflict) {
        return denySourceConflict();
    }

    if (input.fromPerson) {
        return denyFromPerson();
    }

    return input.sourceCorrected ? denySourceCorrected() : undefined;
}

/**
 * The state a write LEAVES (ADR-0089): a recipe is never PUBLISHED and PUBLIC unless every refusal below is answered, whichever
 * path made it public. `evaluateVisibility` judges a requested move; this judges the result, so a public draft that reached its
 * state by a race is still refused at publish. An owner-only public DRAFT is allowed, because no one else can read it.
 *
 * ⛔ The ORDER of refusals is the contract, and each route's composition meets it: containment (a contained test principal
 * never publishes, ADR-0040), then the copy guard, then private-only, then `sourceConflict` (the feature-020 seam), then `fromPerson`, then `sourceCorrected`, then
 * `statementRequired` (which survives 020). One call asks them all, so no route can ask them in another order. Pure.
 *
 * @param input - The status and visibility after the write, the source, and the caller's containment; each fact is documented on its field.
 * @returns The first refusal for a published, public result; else an allow.
 */
export function evaluatePublishedState(
    input: ContainmentSubject & {
        readonly status: RecipeStatus;
        readonly visibility: RecipeVisibility;
        readonly sourceType: RecipeSourceType;
        readonly sourceKind: RecipeSourceKind | null;
        /** Whether a third-party source was ever stated (`sourceConflictOf`). REQUIRED. */
        readonly sourceConflict: boolean;
        /** Whether the cook said the recipe is another person's (`fromPersonOf`). REQUIRED. */
        readonly fromPerson: boolean;
        /** Whether a staff correction holds the recipe off Public (`recipes.source_correction_hold`). REQUIRED. */
        readonly sourceCorrected: boolean;
        /** Whether {@link copyGuard} holds the recipe off Public. REQUIRED. */
        readonly publicVersionCopy: boolean;
        /** Whether the cook must still say "I wrote this" (`statementRequiredOf`). REQUIRED. */
        readonly statementRequired: boolean;
    },
): VisibilityDecision {
    // ⛔ The one refusal that does not wait for a published recipe: a PUBLIC DRAFT of a held recipe is answered here, as a typed
    // refusal. The database no longer refuses it (migration 0099 dropped the CHECK; the read rule hides a held recipe, ADR-0105),
    // so this stays until P8h (the writer flip) and P10 (the save sheet) replace it. Containment is asked first, as everywhere.
    if (
        input.sourceCorrected &&
        input.visibility === RecipeVisibility.PUBLIC &&
        input.status !== RecipeStatus.PUBLISHED
    ) {
        const containment = evaluateContainment({
            principalKind: input.principalKind,
            containment: input.containment,
            action: 'publish',
        });

        return containment.allowed
            ? denySourceCorrected()
            : { allowed: false, denial: 'contained', reason: containment.reason };
    }

    if (input.status !== RecipeStatus.PUBLISHED || input.visibility !== RecipeVisibility.PUBLIC) {
        return allow('The recipe is not left published and public.');
    }

    return (
        publicRefusalOf(input) ??
        (input.statementRequired ? denyStatementRequired() : allow('The recipe may be left published and public.'))
    );
}

/**
 * Evaluate the C-004 visibility policy for a requested transition. Pure — inputs only.
 */
export function evaluateVisibility(input: VisibilityPolicyInput): VisibilityDecision {
    const { sourceType, sourceKind, isPremium, hasAvailablePrivateSlot, requested } = input;

    if (requested === RecipeVisibility.PUBLIC) {
        return publicRefusalOf(input) ?? allow('User-created and imported-public recipes may be public.');
    }

    // requested === RecipeVisibility.PRIVATE
    switch (privateRuleOf(sourceType, sourceKind)) {
        case 'slots':
            if (isPremium) {
                return allow('Premium users may make their own recipes private.');
            }

            return hasAvailablePrivateSlot
                ? allow('A free-tier user may keep their own recipe private in a free private slot.')
                : denyNoSlot('All of your private slots are in use.');
        case 'privateOnly':
            // Private-only labels (they can never be public), and since ADR-0073 they use a slot like any other
            // private recipe: Premium is no longer needed, and a free cook with no slot cannot keep a new one.
            if (isPremium) {
                return allow('Premium users may keep imported physical-book and paid recipes private.');
            }

            return hasAvailablePrivateSlot
                ? allow('A free-tier user may keep an imported physical-book or paid recipe private in a free slot.')
                : denyNoSlot('All of your private slots are in use.');
    }
}

/**
 * Whether a save that carries `heldSave` makes the recipe private in the same write (heldPublicSave KTD-8, redteam R3): the cook
 * chose `'private'` for a recipe that is published and public before the write and published after it. Held or not: a hold can
 * clear between an offline choice and the drain, and set-visibility's public-to-private is allowed for any owned recipe. Every
 * other state answers as if the field were absent (a draft, a private recipe, a write that returns it to a draft, `'hide'`,
 * which waits for the hide change set). The facts are the STORED ones, read under the row lock. Pure.
 *
 * ⛔ A move to private takes a slot: the caller asserts it exactly as it does for a statement that forces private.
 */
export function savesPrivateOnChoice(input: {
    readonly heldSave: HeldSave | undefined;
    readonly status: RecipeStatus;
    readonly visibility: RecipeVisibility;
    readonly afterStatus: RecipeStatus;
}): boolean {
    return (
        input.heldSave === 'private' &&
        input.status === RecipeStatus.PUBLISHED &&
        input.visibility === RecipeVisibility.PUBLIC &&
        input.afterStatus === RecipeStatus.PUBLISHED
    );
}

/**
 * The policy-allowed default visibility for a freshly-cloned recipe, derived from the source's
 * `sourceType` and visibility: a clone of a PRIVATE source is `private` (FR-005c: only its owner can clone it, and the
 * copy stays as private as the original); `imported_physical`/`imported_paid` clones default to `private` (they may
 * not be public); everything else defaults to `public` — EXCEPT for a contained test principal (ADR-0040), whose clone
 * always defaults to `private`, because a default is a publish nobody asked for, and so does a clone of a recipe held by the
 * evidence rule (`sourceConflict`: the clone inherits the evidence), said to be another person's (`fromPerson`), or a copy
 * of a public version (`publicVersionCopy`). Pure.
 *
 * ⛔ A clone that lands `private` is a move to private like any other (ADR-0073 section 3): the caller takes the
 * per-user lock and the slot check before writing it. This function only says what the default IS.
 */
export function defaultCloneVisibility(
    sourceType: RecipeSourceType,
    sourceKind: RecipeSourceKind | null,
    cloner: ContainmentSubject,
    sourceVisibility: RecipeVisibility,
    held: {
        readonly sourceConflict: boolean;
        readonly fromPerson: boolean;
        readonly sourceCorrected: boolean;
        readonly publicVersionCopy: boolean;
    },
): RecipeVisibility {
    if (
        isContained(cloner) ||
        sourceVisibility === RecipeVisibility.PRIVATE ||
        held.sourceConflict ||
        held.fromPerson ||
        held.sourceCorrected ||
        held.publicVersionCopy
    ) {
        return RecipeVisibility.PRIVATE;
    }

    return privateRuleOf(sourceType, sourceKind) === 'privateOnly' ? RecipeVisibility.PRIVATE : RecipeVisibility.PUBLIC;
}
