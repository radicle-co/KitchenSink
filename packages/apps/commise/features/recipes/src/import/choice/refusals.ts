/**
 * What a refused or unanswered command does to the page. One exhaustive switch over the refusal's code.
 */
import {
    isImportQuotaExceededError,
    isInvalidRequestError,
    isPrivateFoodsOnPublicRecipeError,
    isPrivateSlotsFullError,
    isPublicVersionRefusedError,
} from '@kitchensink/recipe-service-client';
import type { PublicVersionOffer, PublicVersionRefusal } from '@kitchensink/schema-recipe';

import type { Notice, VersionKey } from './importChoiceMachine.js';

export type PublicVersionCommandName = 'start' | 'publish' | 'keepPrivate' | 'retry' | 'cancel' | 'delete' | 'save';

interface RefusalContext {
    readonly command: PublicVersionCommandName;
    /** The version the command acted on; `undefined` before there is one. */
    readonly version: VersionKey | undefined;
    readonly ageAsked: boolean;
}

/** What the page does, and whether the item, the job and the offer are read again. */
type Reaction = { readonly reread: boolean } & (
    | { readonly kind: 'say'; readonly notice: Notice | null }
    /** `offer` is `undefined` when the changed offer holds a word this app does not know. */
    | { readonly kind: 'offerChanged'; readonly offer: PublicVersionOffer | undefined }
    | { readonly kind: 'openRecipe'; readonly recipeId: string }
    | { readonly kind: 'askAge' | 'slotsFull' }
);

const say = (notice: Notice | null, reread = false): Reaction => ({ kind: 'say', notice, reread });

/** Which version a notice is about; before there is one, none. */
const aboutOf = ({ version }: RefusalContext): { readonly of?: VersionKey } =>
    version === undefined ? {} : { of: version };

function reactionToRefusal(refusal: PublicVersionRefusal, context: RefusalContext): Reaction {
    const about = aboutOf(context);

    switch (refusal.code) {
        case 'OFFER_CHANGED':
            return { kind: 'offerChanged', offer: refusal.details.offer, reread: true };
        case 'PUBLIC_VERSION_EXISTS':
            return say({ kind: 'publicExists', recipeId: refusal.details.recipeId }, true);
        case 'ITEM_SAVED':
            return { kind: 'openRecipe', recipeId: refusal.details.recipeId, reread: false };
        case 'IMPORT_AUTHORED_HAS_NO_CHOICE':
        case 'ITEM_NOT_PASTE':
        case 'NOT_RETRYABLE':
        case 'NOT_KEEPABLE':
            return say(null, true);
        case 'ATTEMPTS_USED':
            return say(context.command === 'start' ? { kind: 'attemptsUsed' } : null, true);
        case 'ITEM_NOT_READY':
            return say({ kind: 'itemNotReady' });
        case 'LINES_UNREAD':
            return say({ kind: 'unreadLines', lines: refusal.details.lines });
        case 'LINES_CHANGED':
            return say({ kind: 'linesChanged', ...about }, true);
        case 'PRIVATE_COPY_CHANGED':
            return say({ kind: 'copyChanged', ...about });
        case 'UNSAFE_CHARACTERS':
            return say({ kind: 'unsafe', details: refusal.details, ...about });
        case 'FACT_FLAGS':
            return say({ kind: 'factFlags', flags: refusal.details.flags, ...about });
        case 'TOO_SIMILAR':
            return say({ kind: 'tooSimilar', ...about });
        case 'CHECK_UNAVAILABLE':
            return say({ kind: 'checkUnavailable', ...about });
        case 'AGE_CONFIRM_NEEDED':
            return context.ageAsked ? say({ kind: 'checkUnavailable', ...about }) : { kind: 'askAge', reread: false };
    }
}

/** What a failed command does. Never the words of a version conflict. Pure. */
export function reactionTo(error: unknown, context: RefusalContext): Reaction {
    if (isPublicVersionRefusedError(error)) {
        return reactionToRefusal(error.refusal, context);
    }

    if (isPrivateSlotsFullError(error)) {
        return { kind: 'slotsFull', reread: false };
    }

    if (isImportQuotaExceededError(error)) {
        return say({ kind: 'allowance', resetsAt: error.resetsAt });
    }

    // The server refused it, so it is not a publish with no answer.
    if (isPrivateFoodsOnPublicRecipeError(error)) {
        return say({ kind: 'privateFoods', lines: error.lines, ...aboutOf(context) });
    }

    if (context.command === 'save') {
        return say({ kind: 'saveFailed' }, true);
    }

    // A body this client refused to send never reached the service.
    const kind = context.command === 'publish' && !isInvalidRequestError(error) ? 'publishNoAnswer' : 'notSent';

    return say({ kind, ...aboutOf(context) }, true);
}
