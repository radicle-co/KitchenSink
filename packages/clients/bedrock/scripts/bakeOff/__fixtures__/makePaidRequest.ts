import { expect } from 'vitest';

import { CALL_SETTINGS } from '../callSettings.js';
import { CANDIDATES } from '../candidates.js';
import type { PaidRequest } from '../paidCall.js';

export const NOVA_PRO = CANDIDATES.at(1) ?? expect.fail('no second candidate');
/** 660 input tokens at 0.80 and 42 output tokens at 3.20 dollars a million. */
export const ANSWER_MICROS = 528 + 135;

export const makePaidRequest = (over: Partial<PaidRequest> = {}): PaidRequest => ({
    candidate: NOVA_PRO,
    // Long enough that the counted input stays under the reserved bound.
    systemPrompt: 'Rewrite the steps.'.repeat(60),
    userMessage: 'Boil the water.',
    templateDigest: 'template',
    recipeId: 'e001',
    attempt: 1,
    settings: CALL_SETTINGS,
    digests: { set: 's', written: 'w', cut: 'c', names: 'n' },
    ...over,
});
