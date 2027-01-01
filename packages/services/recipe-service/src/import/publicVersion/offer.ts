/**
 * @module What the server offers the cook for one imported recipe (spec 003B FR-005 to FR-008a): a choice, private only and
 * why, the public version that exists, or a dead end.
 *
 * @pattern Specification: {@link offerOf} judges plain facts, and one ordered list holds the order of the reasons.
 */
import type { z } from 'zod';

import type { PublicVersionOffer, shownPublicVersionOfferSchema } from '../../recipes/publicVersion.schema.js';
import {
    classifySource,
    paidPublicEligibility,
    statedOptOut,
    type ListCovers,
    type PaidPublicEligibility,
    type SourceClassification,
    type SourceFacts,
    type SourceLists,
} from '../domain/sourceClassification.js';

type PrivateOnlyReason = Extract<PublicVersionOffer, { kind: 'privateOnly' }>['reason'];

/** The public version that already holds a page. `recipeId` is there only when every reader can open it. */
export type PageHolder = Omit<Extract<PublicVersionOffer, { kind: 'publicExists' }>, 'kind'>;

/** What the offer is judged from. */
export interface OfferFacts {
    readonly switchOpen: boolean;
    readonly holder: PageHolder | undefined;
    readonly hasSourceAddress: boolean;
    readonly credit: SourceClassification['credit'];
    readonly eligibility: PaidPublicEligibility;
    /** `notRead` is not looked at yet, which is never the same as not sure. Any other word is a language code. */
    readonly language: 'notRead' | 'uncertain' | 'unsupported' | (string & {});
    readonly hasSteps: boolean;
    readonly budgetSpent: boolean;
    readonly hasSlot: boolean;
}

/** One reason to hold a version back. `paid`: with no free slot it is a paid dead end. */
interface Withholding {
    readonly reason: PrivateOnlyReason;
    readonly applies: (facts: OfferFacts) => boolean;
    readonly paid?: true;
}

const refusedAs =
    (reason: Extract<PaidPublicEligibility, { kind: 'refused' }>['reason']) =>
    (facts: OfferFacts): boolean =>
        facts.eligibility.kind === 'refused' && facts.eligibility.reason === reason;

/** In the order the cook sees them: the first that applies is the one shown. The switch and a holder come before all. */
const WITHHOLDINGS: readonly Withholding[] = [
    { reason: 'noSourceAddress', applies: (facts) => !facts.hasSourceAddress },
    { reason: 'publisherOptOut', applies: refusedAs('publisherOptOut') },
    { reason: 'aiOptOut', applies: refusedAs('aiOptOut') },
    { reason: 'paidSignature', applies: refusedAs('paidSignature'), paid: true },
    // Without steps there is no language to judge.
    { reason: 'languageUnsupported', applies: (facts) => facts.hasSteps && facts.language === 'unsupported' },
    { reason: 'languageUncertain', applies: (facts) => facts.hasSteps && facts.language === 'uncertain' },
    { reason: 'paidRecent', applies: refusedAs('paidRecent'), paid: true },
    { reason: 'noSteps', applies: (facts) => !facts.hasSteps },
    { reason: 'budget', applies: (facts) => facts.budgetSpent },
];

/** Private only, or with no free slot a dead end, because the private save would be refused. */
function withheld(facts: OfferFacts, { reason, paid }: Pick<Withholding, 'reason' | 'paid'>): PublicVersionOffer {
    if (!facts.hasSlot) {
        return { kind: 'deadEnd', reason: paid === true ? 'paid' : 'noWrite' };
    }

    const { eligibility } = facts;
    const holdEndsOn =
        reason === 'paidRecent' && eligibility.kind === 'refused' && eligibility.reason === 'paidRecent'
            ? eligibility.holdEndsOn
            : undefined;

    return { kind: 'privateOnly', reason, ...(holdEndsOn === undefined ? {} : { holdEndsOn }) };
}

/**
 * The offer for one imported recipe.
 *
 * @param facts - What is known now.
 * @returns The offer. An unread signal never refuses; it only makes the credit `paid`. Pure.
 */
export function offerOf(facts: OfferFacts): PublicVersionOffer {
    if (!facts.switchOpen) {
        return withheld(facts, { reason: 'switchOff' });
    }

    if (facts.holder !== undefined) {
        return { kind: 'publicExists', ...facts.holder };
    }

    const found = WITHHOLDINGS.find((withholding) => withholding.applies(facts));

    if (found !== undefined) {
        return withheld(facts, found);
    }

    return { kind: facts.hasSlot ? 'choice' : 'publicOnly', credit: facts.credit };
}

/**
 * What a source is and whether a public version may be made of it. An open source is never asked about paid eligibility,
 * because it is published in the cook's own words. A stated opt-out refuses it as it refuses any other source.
 *
 * @param facts - What is known of the source.
 * @param lists - The three source lists.
 * @param covers - How a list of sites matches a site.
 * @param clock - Milliseconds since the epoch.
 * @returns The classification with the eligibility. Pure.
 */
export function standingOf(
    facts: SourceFacts,
    lists: SourceLists,
    covers: ListCovers,
    clock: { readonly now: () => number },
): SourceClassification & { readonly eligibility: PaidPublicEligibility } {
    const classified = classifySource(facts, lists, covers);
    const eligibility: PaidPublicEligibility =
        classified.classification === 'open'
            ? (statedOptOut(facts) ?? { kind: 'allowed' })
            : paidPublicEligibility(facts, clock);

    return { ...classified, eligibility };
}

/**
 * Whether Publish may go on with what the client showed. Slots are never compared: `choice` and `publicOnly` differ by a
 * slot fact only.
 *
 * @param offer - The offer computed now.
 * @param shown - The offer the client showed.
 * @returns Whether it may. Pure.
 */
export function publishGate(offer: PublicVersionOffer, shown: z.infer<typeof shownPublicVersionOfferSchema>): boolean {
    return (offer.kind === 'choice' || offer.kind === 'publicOnly') && offer.credit === shown.credit;
}
