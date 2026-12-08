'use client';

/**
 * @module CookingTimerOffer — the "Time 20 min" offer under a step: one house button.
 *
 * Presentational: props → JSX.
 *
 * @componentKind render
 */
import { Button } from '@commise/ui/button';
import type { TimerRowAction } from '@commise/ui/cooking-timer-row';
import type { FC } from 'react';

/** Props for {@link CookingTimerOffer}. */
export interface CookingTimerOfferProps {
    readonly offer: TimerRowAction;
}

/** The web offer. */
export const CookingTimerOffer: FC<CookingTimerOfferProps> = ({ offer }) => (
    <div className="px-2">
        <Button
            variant="secondary"
            onPress={offer.onPress}
            {...(offer.focusId === undefined ? {} : { focusId: offer.focusId })}
        >
            {offer.label}
        </Button>
    </div>
);
