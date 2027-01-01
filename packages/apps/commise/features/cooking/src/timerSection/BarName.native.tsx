/**
 * @module BarName.native — who the closed bar's timer is, beside the time.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { BarNameProps } from './sectionProps.js';

/**
 * The name beside the time.
 *
 * @componentKind render
 */
export const BarName: FC<BarNameProps> = ({ name, nameRole }) => (
    <YStack flexShrink={1}>
        <Text typeRole={nameRole} color="$ink">
            {name}
        </Text>
    </YStack>
);
