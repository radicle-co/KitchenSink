/**
 * @module BarNameOwnRow.native — the name of the closed bar's timer on a row of its own.
 */
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { BarNameProps } from './sectionProps.js';

/**
 * The name on a row of its own.
 *
 * @componentKind render
 */
export const BarNameOwnRow: FC<BarNameProps> = ({ name, nameRole }) => (
    <YStack flexBasis="100%">
        <Text typeRole={nameRole} color="$ink">
            {name}
        </Text>
    </YStack>
);
