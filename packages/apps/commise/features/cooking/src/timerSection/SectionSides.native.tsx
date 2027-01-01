import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { SectionSidesProps } from './sectionProps.js';

/**
 * The side pads of the open section.
 *
 * @componentKind render
 */
export const SectionSides: FC<SectionSidesProps> = ({ start, end, children }) => (
    <YStack paddingStart={start} paddingEnd={end}>
        {children}
    </YStack>
);
