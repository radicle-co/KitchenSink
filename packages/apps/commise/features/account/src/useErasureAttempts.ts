/**
 * @module @commise/features-account/useErasureAttempts — every erasure attempt of one cook, read from the mutation
 * cache, so it outlives the dialog that made it.
 */
import { useMutationState, type MutationState } from '@tanstack/react-query';

import { erasureMutationKey, type ErasurePress, type ErasureStepError } from './erasureSequence.js';

/**
 * Every attempt of one cook's erasure, oldest first, from whichever dialog started it.
 *
 * @param cook - The signed-in cook. A reader is not told when only the cook changes, so mount it anew per cook.
 * @returns The state of each attempt.
 */
export function useErasureAttempts(cook: string): readonly MutationState<void, ErasureStepError, ErasurePress>[] {
    return useMutationState<MutationState<void, ErasureStepError, ErasurePress>>({
        filters: { mutationKey: erasureMutationKey(cook) },
    });
}
