import { Button } from '@commise/ui/button';
import { ScrollerControl } from '@commise/ui/fading-scroller';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { StartButtonProps } from './sectionProps.js';

/**
 * Start the step's timer: the width of the step's text column, at most 360.
 *
 * @pattern Composite — nests the Start button and its refusal
 * @componentKind orchestration
 */
export const StartButton: FC<StartButtonProps> = ({ label, icon, refusal, onPress }) => (
    <YStack width="100%" maxWidth={360} gap="$2">
        <ScrollerControl>
            <Button variant="actionSoft" size="lgSnug" icon={icon} onPress={onPress}>
                {label}
            </Button>
        </ScrollerControl>
        {refusal === undefined ? null : (
            <YStack role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
                <Text typeRole="meta" color="$ink">
                    {refusal}
                </Text>
            </YStack>
        )}
    </YStack>
);
