/**
 * @module page/PreviousStep (native) — the step before, small and ticked, above the current step (desktop widths).
 */
import { Icon } from '@commise/ui/icon';
import { androidHyphenation, fitLine } from '@commise/ui/line-fit';
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { textWidths } from './pageLayout.js';
import type { PreviousStepProps } from './pageProps.js';

/**
 * The step before.
 *
 * @componentKind orchestration
 */
export const PreviousStep: FC<PreviousStepProps> = ({ step }) => {
    const room = useCookingRoom();
    const width = textWidths(room).previous;

    return (
        <XStack gap="$4" paddingHorizontal="$6">
            <Icon name="check" size={16} tone="inkMuted" />
            <YStack flex={1}>
                {step.lines.map((line, index) => {
                    const fitted = fitLine(line, width, 'meta', room.scale);

                    return (
                        <ScrollerText
                            key={index}
                            typeRole={fitted.typeRole}
                            color="$inkMuted"
                            android_hyphenationFrequency={androidHyphenation(fitted.text)}
                        >
                            {fitted.text}
                        </ScrollerText>
                    );
                })}
            </YStack>
        </XStack>
    );
};
