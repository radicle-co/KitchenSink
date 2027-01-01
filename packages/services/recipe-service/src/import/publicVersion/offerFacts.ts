/**
 * @module What the offer is judged from, as the stored evidence of a pasted page and the recipe's title give it.
 *
 * @pattern Anti-Corruption Layer: the stored column, read into the classifier's facts.
 */
import type { z } from 'zod';

import { comparisonForm } from '@kitchensink/wording-fingerprint/comparison-words';

import type { storedPasteEvidenceSchema } from '../../recipes/import.schema.js';
import type { ImportItem } from '../dal/recipeImportItems.dal.js';
import { siteOf } from '../domain/sourceLists.js';
import type { SourceFacts } from '../domain/sourceClassification.js';

/** The evidence column as {@link storedPasteEvidenceSchema} reads it. */
export type StoredEvidence = z.infer<typeof storedPasteEvidenceSchema>;

/**
 * Whether the title holds the publisher's name as whole words, without a leading "the" in the name.
 *
 * @param title - The recipe's title.
 * @param publisher - The publisher's stated name.
 * @returns `null` when the name has no word to look for. Pure.
 */
export function titleNamesPublisher(title: string, publisher: string): boolean | null {
    const name = comparisonForm(publisher).split(' ');
    const words = (name[0] === 'the' ? name.slice(1) : name).join(' ');

    return words === '' ? null : ` ${comparisonForm(title)} `.includes(` ${words} `);
}

/**
 * Whether an item is asked about a public version: a paste, not written by the cook and not saved. The save clears the
 * page's facts, so a saved item has no true answer.
 *
 * @param item - The item as the list reads it.
 * @returns Whether it gets a source and an offer. Pure.
 */
export function asksForAnOffer(item: Pick<ImportItem, 'channel' | 'statementKind' | 'stage'>): boolean {
    return item.channel === 'paste' && item.statementKind !== 'authored' && item.stage !== 'saved';
}

/** The page's address and the facts about its source. */
export interface PageFacts {
    readonly address: string | undefined;
    readonly source: SourceFacts;
}

/**
 * The facts of a pasted item. A key that the page was not read for stays missing, and a `null` stays "the page says
 * nothing".
 *
 * @param evidence - The stored evidence, or `null` for none.
 * @param title - The recipe's title, for the signature.
 * @returns The facts. Pure.
 */
export function sourceFactsOf(evidence: StoredEvidence | null, title: string): PageFacts {
    const page = evidence?.page;

    if (page === undefined) {
        return { address: undefined, source: {} };
    }

    const publisher = page.credit?.publisher;

    return {
        address: page.address,
        source: {
            site: page.address === undefined ? undefined : siteOf(page.address),
            payment: page.payment,
            publisherOptOut: page.publisherOptOut,
            aiOptOut: page.aiOptOut,
            licence: page.licence,
            publishedOn: page.publishedOn,
            paidSignature: publisher === undefined ? null : titleNamesPublisher(title, publisher),
        },
    };
}
