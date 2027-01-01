import { snugButtonHeight } from '@commise/ui/button';
import { Text, useTextScale } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TimerWordsProps } from './sectionProps.js';

/**
 * What stands where Start stood: as high as the button, so that nothing moves.
 *
 * @componentKind render
 */
export const StartedLine: FC<TimerWordsProps> = ({ words }) => (
    <YStack minHeight={snugButtonHeight(useTextScale())} justifyContent="center">
        <Text typeRole="cardTitle" color="$ink">
            {words}
        </Text>
    </YStack>
);
