import { Surface } from '@commise/ui/surface-tone';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { RingingBell } from './RingingBell.native.js';
import type { DoneTrayRowProps } from './sectionProps.js';

/**
 * The row of a timer that is done, on the amber: the bell and who it is, then its buttons and the step's words as
 * children of one wrapping row.
 *
 * @pattern Composite — nests the bell, and the row's buttons and words, on the amber
 * @componentKind orchestration
 */
export const DoneTrayRow: FC<DoneTrayRowProps> = ({ name, nameRole, line, spoken, children }) => (
    <Surface tone="ringing">
        <XStack flexWrap="wrap" alignItems="center" columnGap="$3">
            <RingingBell />
            <YStack accessible aria-label={spoken} flex={1}>
                <Text typeRole={nameRole} color="$onRinging">
                    {name}
                </Text>
                {line === undefined ? null : (
                    <Text typeRole="meta" color="$onRinging">
                        {line}
                    </Text>
                )}
            </YStack>
            {children}
        </XStack>
    </Surface>
);
