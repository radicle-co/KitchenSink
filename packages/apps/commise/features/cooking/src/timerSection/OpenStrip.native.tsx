import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { OpenStripProps } from './sectionProps.js';

/**
 * The top of the open section, with its grab bar.
 *
 * @componentKind render
 */
export const OpenStrip: FC<OpenStripProps> = ({ strip, bar }) => (
    <YStack testID="open-strip" aria-hidden height={strip} paddingTop={bar} alignItems="center">
        <YStack width={36} height={4} flexShrink={0} borderRadius="$full" backgroundColor="$lineControl" />
    </YStack>
);
