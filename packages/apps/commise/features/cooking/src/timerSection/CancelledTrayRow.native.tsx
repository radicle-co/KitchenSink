import { Button } from '@commise/ui/button';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import type { CancelledTrayRowProps } from './sectionProps.js';

/**
 * The row of a cancelled timer, in its place, with the way back.
 *
 * @componentKind render
 */
export const CancelledTrayRow: FC<CancelledTrayRowProps> = ({ name, line, spoken, refusal, undo }) => (
    <YStack gap="$2">
        <XStack alignItems="center" gap="$3">
            <YStack accessible aria-label={spoken} flex={1}>
                <Text typeRole="bodyStrong" color="$ink">
                    {name}
                </Text>
                <Text typeRole="meta" color="$inkMuted">
                    {line}
                </Text>
            </YStack>
            <Button
                variant="soft"
                size="mdSnug"
                focusId={undo.focusId}
                accessibilityLabel={undo.accessibilityLabel}
                onPress={undo.onPress}
            >
                {undo.label}
            </Button>
        </XStack>
        {refusal === undefined ? null : (
            <YStack role="alert" accessibilityLiveRegion="assertive" collapsable={false}>
                <Text typeRole="meta" color="$ink">
                    {refusal}
                </Text>
            </YStack>
        )}
    </YStack>
);
