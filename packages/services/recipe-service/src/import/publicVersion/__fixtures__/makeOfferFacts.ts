import type { OfferFacts } from '../offer.js';

/** An import whose page may go public: the switch is open, nobody holds the page and a private slot is free. */
export function makeOfferFacts(overrides: Partial<OfferFacts> = {}): OfferFacts {
    return {
        switchOpen: true,
        holder: undefined,
        hasSourceAddress: true,
        credit: 'free',
        eligibility: { kind: 'allowed' },
        language: 'en',
        hasSteps: true,
        budgetSpent: false,
        hasSlot: true,
        ...overrides,
    };
}
