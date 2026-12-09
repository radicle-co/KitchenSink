/**
 * @module CookingTimerOffer — the "Time 20 min" offer under a step: one house button.
 *
 * Presentational: props → JSX.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { View } from 'tamagui';

import type { CookingTimerOfferProps } from './CookingTimerOffer.js';

/**
 * The native offer.
 *
 * @componentKind render
 */
export const CookingTimerOffer: FC<CookingTimerOfferProps> = ({ offer }) => (
    <View alignItems="flex-start">
        <Button variant="secondary" onPress={offer.onPress} focusId={offer.focusId}>
            {offer.label}
        </Button>
    </View>
);
