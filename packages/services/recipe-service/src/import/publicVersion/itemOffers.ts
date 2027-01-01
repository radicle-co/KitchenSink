/**
 * @module The source and the offer of each pasted item that a view shows (spec 003B FR-005 to FR-008a).
 *
 * @pattern Facade over the three reads the offer needs, each asked once for all shown items.
 */
import { Inject, Injectable, Logger } from '@nestjs/common';

import { sourceLinkKey } from '@kitchensink/recipe-core/source-link-key';

import type { RecipeDrizzle } from '../../database/client.js';
import { DrizzleProvider } from '../../database/database.module.js';
import type { ImportView } from '../../recipes/import.schema.js';
import { storedPasteEvidenceSchema } from '../../recipes/import.schema.js';
import { readSourceLists } from '../dal/sourceLists.dal.js';
import type { ListedImportItem } from '../dal/recipeImportItems.dal.js';
import { lacksHoldStart, type SourceLists } from '../domain/sourceClassification.js';
import { listCovers } from '../domain/sourceLists.js';
import { PUBLIC_VERSIONS_OPEN } from '../import.tokens.js';
import { sourceFactsOf, type PageFacts } from './offerFacts.js';
import { offerOf, standingOf, type PageHolder } from './offer.js';
import { firstRecordedOn, holdersOf } from './pageHolders.dal.js';

/** What a view adds to a pasted item. */
export type ItemOffer = Pick<ImportView['items'][number], 'source' | 'offer'>;

/** One item that gets an offer. */
interface Candidate {
    readonly item: ListedImportItem;
    readonly facts: PageFacts;
    readonly pageKey: string | undefined;
}

const NO_LISTS: SourceLists = { paidSite: new Set(), federalPublisher: new Set(), honouredLicence: new Set() };
const CLOCK = { now: Date.now };

@Injectable()
export class ItemOffers {
    private readonly logger = new Logger(ItemOffers.name);

    public constructor(
        @Inject(DrizzleProvider) private readonly db: RecipeDrizzle,
        @Inject(PUBLIC_VERSIONS_OPEN) private readonly switchOpen: boolean,
    ) {}

    /**
     * The source and offer of the pasted items among `items`. An item the cook wrote has none, and neither has one whose
     * stored evidence does not read. With the switch closed no source is told and no page is looked up.
     *
     * @param userId - The cook.
     * @param items - The shown items.
     * @param hasSlot - Whether the cook has a free private slot.
     * @returns The additions by ordinal. No query when no item gets one.
     * @sideEffect Reads the source lists, the pages' holders and their first records, once each.
     */
    public async offersFor(
        userId: string,
        items: readonly ListedImportItem[],
        hasSlot: boolean,
    ): Promise<ReadonlyMap<number, ItemOffer>> {
        const candidates = items.flatMap((item) => this.candidateOf(item));

        if (candidates.length === 0) {
            return new Map();
        }

        const keys = this.switchOpen ? candidates.flatMap((candidate) => candidate.pageKey ?? []) : [];
        const undated = candidates.flatMap(({ facts, pageKey }) =>
            pageKey !== undefined && lacksHoldStart(facts.source, CLOCK) ? [pageKey] : [],
        );
        const [lists, holders, firstDays] = await Promise.all([
            this.switchOpen ? readSourceLists(this.db) : NO_LISTS,
            holdersOf(this.db, keys, {
                userId,
                ownItems: candidates.map(({ item }) => ({ importId: item.importId, ordinal: item.ordinal })),
            }),
            firstRecordedOn(this.db, this.switchOpen ? undated : []),
        ]);

        return new Map(
            candidates.map((candidate) => [
                candidate.item.ordinal,
                this.offerFor(candidate, { lists, holders, firstDays, hasSlot }),
            ]),
        );
    }

    /** The item with its page's facts, or nothing when it gets no offer. */
    private candidateOf(item: ListedImportItem): Candidate[] {
        if (item.channel !== 'paste' || item.statementKind === 'authored') {
            return [];
        }

        const read = storedPasteEvidenceSchema.nullable().safeParse(item.evidence);

        if (!read.success) {
            this.logger.warn({
                message: 'import item evidence does not read',
                importId: item.importId,
                ordinal: item.ordinal,
                paths: read.error.issues.map((issue) => issue.path.join('.')),
            });

            return [];
        }

        const facts = sourceFactsOf(read.data, item.title);

        return [{ item, facts, pageKey: facts.address === undefined ? undefined : sourceLinkKey(facts.address) }];
    }

    /** One candidate's source and offer, from what was read for all. Pure. */
    private offerFor(
        { item, facts, pageKey }: Candidate,
        read: {
            readonly lists: SourceLists;
            readonly holders: ReadonlyMap<string, PageHolder>;
            readonly firstDays: ReadonlyMap<string, string>;
            readonly hasSlot: boolean;
        },
    ): ItemOffer {
        const firstImportedOn = pageKey === undefined ? undefined : read.firstDays.get(pageKey);
        const { classification, credit, eligibility } = standingOf(
            { ...facts.source, firstImportedOn },
            read.lists,
            listCovers,
            CLOCK,
        );
        const offer = offerOf({
            switchOpen: this.switchOpen,
            holder: pageKey === undefined ? undefined : read.holders.get(pageKey),
            hasSourceAddress: pageKey !== undefined,
            credit,
            eligibility,
            // The item holds no language yet.
            language: 'notRead',
            hasSteps: item.saveFacts.stepCount > 0,
            budgetSpent: false,
            hasSlot: read.hasSlot,
        });

        if (!this.switchOpen) {
            return { offer };
        }

        return { source: { classification, domain: facts.source.site ?? null }, offer };
    }
}
