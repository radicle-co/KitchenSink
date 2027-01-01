/**
 * The limits a written text is held against, and the measures they judge. Every measure is made from a kept answer,
 * so a limit can change without a call.
 *
 * @pattern Specification
 */
import { randomBytes } from 'node:crypto';

import { z } from 'zod';

import { languageProfile } from '@kitchensink/recipe-core/step-writing/language-profile';
import type { OutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { keyedShingleHash } from '@kitchensink/wording-fingerprint/keyed-shingle-hash';
import {
    containment,
    fingerprint,
    jaccard,
    stepsText,
    type KeyedHasher,
} from '@kitchensink/wording-fingerprint/word-shingles';

/** The run sizes the table is made for. */
export const RUN_SIZES = [3, 4, 5] as const;

const range = z.strictObject({ least: z.number().nonnegative(), most: z.number().nonnegative() });

export const limitsSchema = z.strictObject({
    /** Only measured limits open the judging part. */
    measured: z.boolean(),
    size: z.literal(RUN_SIZES),
    /** The most the whole text may share with the source; over it is refused. */
    whole: z.number().min(0).max(1),
    /** The most any one step may stand in the whole source; over it is refused. */
    step: z.number().min(0).max(1),
    /** Written over source. Absent means that no limit was found, and refuses nothing. */
    sentences: range.optional(),
    characters: range.optional(),
});

export type Limits = z.infer<typeof limitsSchema>;

/** The run whose sharing asks for a next attempt, whatever size the limits file holds. */
const RETRY_SIZE = 5;

/** No shared run of five words: the strictest value there is, and the one used until limits are measured. */
export const INTERIM_LIMITS: Limits = { measured: false, size: RETRY_SIZE, whole: 0, step: 0 };

/** A hasher under a key made for this run and never stored: nothing here is compared with the product's records. */
export function runHasher(): KeyedHasher {
    return keyedShingleHash({ keyVersion: 1, key: randomBytes(32).toString('hex') });
}

/** How alike a written text and its source are. A side too short to measure gives no number. */
export interface Nearness {
    /** The shared runs over all runs of both texts. */
    readonly whole: number | undefined;
    /** The highest share of one step's runs that stand in the whole source. */
    readonly step: number | undefined;
    /** How many runs of that step are shared: printed beside its share. */
    readonly stepShared: number;
}

/** @returns The wording measures over runs of `size` words. Pure when `hasher` is. */
export function nearnessOf(
    written: readonly string[],
    source: readonly string[],
    size: Limits['size'],
    hasher: KeyedHasher,
): Nearness {
    const stored = fingerprint(stepsText(source), size, hasher);
    const steps = written.flatMap((step) => {
        const print = fingerprint(step, size, hasher);
        const share = containment(print, stored);

        return share === undefined ? [] : [{ share, shared: Math.round(share * print.hashes.size) }];
    });
    const highest = [...steps].sort((a, b) => b.share - a.share || b.shared - a.shared).at(0);

    return {
        whole: jaccard(fingerprint(stepsText(written), size, hasher), stored),
        step: highest?.share,
        stepShared: highest?.shared ?? 0,
    };
}

/** @returns Whether the wording is over one of the limits. A measure without a number is over none. Pure. */
export const isOver = ({ whole, step }: Nearness, limit: Pick<Limits, 'whole' | 'step'>): boolean =>
    (whole ?? 0) > limit.whole || (step ?? 0) > limit.step;

/** Written over source. No number for a language without a profile, or a source with nothing to count. */
export interface LengthRatios {
    readonly sentences: number | undefined;
    readonly characters: number | undefined;
}

const over = (written: number, source: number): number | undefined => (source === 0 ? undefined : written / source);

/** @returns The two length ratios. Sentences are counted step by step, so a step without a full stop is one. Pure. */
export function lengthRatiosOf(
    written: readonly string[],
    source: readonly string[],
    language: OutputLanguage,
): LengthRatios {
    const profile = languageProfile(language);
    const sentences = (steps: readonly string[]): number =>
        steps.reduce((sum, step) => sum + (profile?.sentencesOf(step).length ?? 0), 0);
    const characters = (steps: readonly string[]): number => Array.from(stepsText(steps)).length;

    return {
        sentences: profile === undefined ? undefined : over(sentences(written), sentences(source)),
        characters: over(characters(written), characters(source)),
    };
}
