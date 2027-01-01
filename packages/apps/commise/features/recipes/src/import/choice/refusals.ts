/**
 * What a refused or unanswered command does to the page. One exhaustive switch over the refusal's code.
 */
import {
    isImportQuotaExceededError,
    isInvalidRequestError,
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

interface Reaction {
    readonly notice: Notice | null;
    /** Read the item, the job and the offer again. */
    readonly reread: boolean;
    readonly openRecipe?: string;
    readonly offerChanged?: boolean;
    /** The offer of a changed offer; `undefined` when it holds a word this app does not know. */
    readonly offer?: PublicVersionOffer | undefined;
    readonly askAge?: boolean;
    readonly slotsFull?: boolean;
}

const say = (notice: Notice | null, reread = false): Reaction => ({ notice, reread });

function reactionToRefusal(refusal: PublicVersionRefusal, context: RefusalContext): Reaction {
    const of = context.version;
    const about = of === undefined ? {} : { of };

    switch (refusal.code) {
        case 'OFFER_CHANGED':
            return { ...say(null, true), offerChanged: true, offer: refusal.details.offer };
        case 'PUBLIC_VERSION_EXISTS':
            return say({ kind: 'publicExists', recipeId: refusal.details.recipeId }, true);
        case 'ITEM_SAVED':
            return { ...say(null), openRecipe: refusal.details.recipeId };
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
            return context.ageAsked
                ? { ...say({ kind: 'checkUnavailable', ...about }), askAge: false }
                : { ...say(null), askAge: true };
    }
}

/** What a failed command does. Never the words of a version conflict. Pure. */
export function reactionTo(error: unknown, context: RefusalContext): Reaction {
    if (isPublicVersionRefusedError(error)) {
        return reactionToRefusal(error.refusal, context);
    }

    if (isPrivateSlotsFullError(error)) {
        return { ...say(null), slotsFull: true };
    }

    if (isImportQuotaExceededError(error)) {
        return say({ kind: 'allowance', resetsAt: error.resetsAt });
    }

    if (context.command === 'save') {
        return say({ kind: 'saveFailed' }, true);
    }

    // A body this client refused to send never reached the service.
    const kind = context.command === 'publish' && !isInvalidRequestError(error) ? 'publishNoAnswer' : 'notSent';

    return say({ kind, ...(context.version !== undefined && { of: context.version }) }, true);
}
