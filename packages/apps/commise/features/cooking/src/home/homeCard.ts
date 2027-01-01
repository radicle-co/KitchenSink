/**
 * @module homeCard — which of its four forms a Home card takes. It reads nothing and ends nothing: a gone recipe's
 * session is kept (P30).
 *
 * @pattern Visitor — one discriminated union, decided once, so each shell switches over it exhaustively
 */
import { cookLinkOutcome, countCookableSteps, matchStep, stepDigestsOf } from '@kitchensink/cooking-core';
import type { CookingEntry } from '@commise/features-recipes/session';

import type { CookingScreenRead } from '../cookingViewProps.js';

/**
 * A card's form. `stepNumber` is 1-based: the saved place until the recipe is read, then the step Resume opens.
 * `stepCount` is `undefined` for a recipe with no step to count.
 */
export type HomeCard =
    | { readonly kind: 'loading'; readonly stepNumber: number }
    | { readonly kind: 'fallback'; readonly stepNumber: number }
    | {
          readonly kind: 'full';
          readonly stepNumber: number;
          readonly stepCount: number | undefined;
          readonly title: string;
          readonly photoUrl?: string;
          readonly cuisine?: string;
      }
    | { readonly kind: 'unavailable' };

/** What the card is decided from. */
export interface HomeCardInput {
    readonly entry: CookingEntry;
    /** The recipe read, as cooking mode reads it (`cookingReadOf`). */
    readonly read: CookingScreenRead;
    /** What the recipe read says of its photo and cuisine, which cooking mode does not read. */
    readonly cover?: { readonly coverPhotoUrl?: string | undefined; readonly cuisine?: string | undefined };
    /** Whether the query is waiting to send, as an `offlineFirst` read does with no network. */
    readonly parked: boolean;
    readonly online: boolean;
}

/**
 * The card for one session.
 *
 * @param input - The session and its recipe read.
 * @returns `unavailable` for a recipe Resume would not cook; `fallback` when the read cannot answer now. Pure.
 */
export function homeCardOf({ entry, read, cover, parked, online }: HomeCardInput): HomeCard {
    const stored = entry.step.index + 1;

    switch (read.kind) {
        case 'pending':
            return parked && !online
                ? { kind: 'fallback', stepNumber: stored }
                : { kind: 'loading', stepNumber: stored };
        case 'failed':
            return { kind: 'fallback', stepNumber: stored };
        case 'gone':
            return { kind: 'unavailable' };

        case 'ready': {
            const { status, steps } = read.recipe;
            const outcome = cookLinkOutcome({
                status,
                stepCount: countCookableSteps(steps.map(({ instruction }) => instruction)),
                isOwner: read.viewerIsOwner,
                readable: true,
            });

            if (outcome === 'gone' || outcome === 'noSteps') {
                return { kind: 'unavailable' };
            }

            const digests = stepDigestsOf(steps);
            const at = matchStep(entry.step, digests);

            const { coverPhotoUrl: photoUrl, cuisine } = cover ?? {};
            const face = {
                title: read.recipe.title,
                ...(photoUrl === undefined ? {} : { photoUrl }),
                ...(cuisine === undefined ? {} : { cuisine }),
            };

            return at === undefined
                ? { kind: 'full', stepNumber: stored, stepCount: undefined, ...face }
                : { kind: 'full', stepNumber: at + 1, stepCount: digests.length, ...face };
        }
    }
}

/**
 * The card to draw. A read that is sent again says "pending" once more (an error without data, at Undo, on the return to
 * the app and on reconnect), so the card keeps the form it last settled in until there is a new answer.
 *
 * @param last - The form this recipe's card last settled in.
 * @param next - The form the read says now.
 * @returns The form to draw, on the step of `next`. Pure.
 */
export function settledCardOf(last: HomeCard | undefined, next: HomeCard): HomeCard {
    if (next.kind !== 'loading' || last === undefined) {
        return next;
    }

    return last.kind === 'unavailable' ? last : { ...last, stepNumber: next.stepNumber };
}
