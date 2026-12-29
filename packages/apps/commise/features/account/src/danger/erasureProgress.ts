/**
 * @module @commise/features-account/danger/erasureProgress — where one cook's erasure stands, from all of its attempts.
 *
 * The recipe choice can be made until a recipe step was accepted. A failure at a later step proves that it was, so from
 * then on every try sends the first accepted press again.
 *
 * @pattern State — one closed union derived from the attempts, so nothing is stored beside them
 */
import type { MutationState } from '@tanstack/react-query';

import { isErasureStepError, type ErasurePress, type ErasureStepError } from '../erasureSequence.js';

/** What is read of one attempt. */
export type ErasureAttempt = Pick<
    MutationState<void, ErasureStepError, ErasurePress>,
    'status' | 'error' | 'variables'
>;

/** Where the erasure stands. */
export type ErasureProgress =
    | { readonly phase: 'choosing' }
    | { readonly phase: 'firstTry'; readonly sent: ErasurePress }
    | { readonly phase: 'accepted'; readonly sent: ErasurePress; readonly running: boolean };

/** A success counts as running: until the session is empty, the dialog must not look ready for another press. */
const runs = (attempt: ErasureAttempt): boolean => attempt.status === 'pending' || attempt.status === 'success';

/** The recipe step of this attempt passed, or it would not have failed at a later one. */
const passedRecipes = (attempt: ErasureAttempt): boolean =>
    isErasureStepError(attempt.error, 'account') || isErasureStepError(attempt.error, 'exit');

/**
 * @param attempts - One cook's attempts, oldest first.
 * @returns Where the erasure stands. Pure.
 */
export function erasureProgressOf(attempts: readonly ErasureAttempt[]): ErasureProgress {
    const newest = attempts.at(-1);
    const sent = attempts.find(passedRecipes)?.variables;

    if (sent !== undefined) {
        return { phase: 'accepted', sent, running: newest !== undefined && runs(newest) };
    }

    return newest?.variables !== undefined && runs(newest)
        ? { phase: 'firstTry', sent: newest.variables }
        : { phase: 'choosing' };
}

/**
 * How often the page has to say that the sign-out failed: once for the first failed sign-out, and once for every
 * failure after it. Zero means that the sign-out never failed.
 *
 * @param attempts - One cook's attempts, oldest first.
 * @returns The count. Pure.
 */
export function erasureClosingsOf(attempts: readonly ErasureAttempt[]): number {
    const first = attempts.findIndex((attempt) => isErasureStepError(attempt.error, 'exit'));

    return first === -1 ? 0 : attempts.slice(first).filter((attempt) => attempt.status === 'error').length;
}
