/**
 * @module CookingTimerOffer — the "Time 20 min" offer under a step: one house button.
 *
 * Presentational: props → JSX.
 *
 * @componentKind render
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';
import { View } from 'tamagui';

import type { CookingTimerOfferProps } from './CookingTimerOffer.js';

/** The native offer. */
export const CookingTimerOffer: FC<CookingTimerOfferProps> = ({ offer }) => (
    <View paddingHorizontal="$2" alignItems="flex-start">
        <Button variant="secondary" onPress={offer.onPress} focusId={offer.focusId}>
            {offer.label}
        </Button>
    </View>
);
