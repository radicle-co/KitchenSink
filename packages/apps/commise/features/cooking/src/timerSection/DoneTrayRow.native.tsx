import { Button } from '@commise/ui/button';
import { Surface } from '@commise/ui/surface-tone';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { RingingBell } from './RingingBell.native.js';
import type { DoneTrayRowProps } from './sectionProps.js';

/**
 * The row of a timer that is done, on the amber, with the step's words under its name.
 *
 * @componentKind render
 */
export const DoneTrayRow: FC<DoneTrayRowProps> = ({ name, line, spoken, buttons, add, stop, children }) => (
    <Surface tone="ringing">
        <YStack gap="$2">
            <XStack flexWrap="wrap" alignItems="center" gap="$2">
                <RingingBell />
                <YStack accessible aria-label={spoken} flex={1}>
                    <Text typeRole="cardTitle" color="$onRinging">
                        {name}
                    </Text>
                    <Text typeRole="meta" color="$onRinging">
                        {line}
                    </Text>
                </YStack>
                <XStack
                    testID="done-row-buttons"
                    gap="$2"
                    flexBasis={buttons === 'under' ? '100%' : 'auto'}
                    paddingStart={buttons === 'under' ? 56 : 0}
                >
                    <Button
                        variant="ringingButton"
                        size="mdSnug"
                        accessibilityLabel={add.accessibilityLabel}
                        onPress={add.onPress}
                    >
                        {add.label}
                    </Button>
                    <Button
                        variant="onRinging"
                        size="mdSnug"
                        focusId={stop.focusId}
                        accessibilityLabel={stop.accessibilityLabel}
                        onPress={stop.onPress}
                    >
                        {stop.label}
                    </Button>
                </XStack>
            </XStack>
            <YStack paddingStart={56}>{children}</YStack>
        </YStack>
    </Surface>
);
