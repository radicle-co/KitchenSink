/**
 * @module ringing/DoneStepWords (native) — the cook's words under a done timer: one link to the step, and the range note
 * under it (R25). A word wider than its column breaks at marked points at its full size.
 */
import { androidHyphenation, fitLine } from '@commise/ui/line-fit';
import { PressScale } from '@commise/ui/press-scale';
import { ScrollerText } from '@commise/ui/scroller-text';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../../room/useCookingRoom.native.js';
import type { DoneStepWordsProps } from './doneStepWordsProps.js';

/**
 * The words, the link to their step and the range note.
 *
 * @componentKind orchestration
 */
export const DoneStepWords: FC<DoneStepWordsProps> = ({ lines, range, label, width, onOpen }) => {
    const { scale } = useCookingRoom();
    const words = lines.join(' ');
    const fitted = fitLine(words, width, 'body', scale);
    const linked = lines.length > 0 || label !== undefined;
    const gap = lines.length > 0 ? ' ' : '';

    return (
        <YStack>
            {linked && (
                // `PressScale` owns the one press responder (G6), and states the link role.
                <PressScale accessibilityRole="link" onPress={onOpen}>
                    <YStack minHeight={48}>
                        <ScrollerText
                            typeRole={fitted.typeRole}
                            color="$onRinging"
                            // Heard by the cook's words, not by the drawn break points.
                            aria-label={[words, label].filter(Boolean).join(' ')}
                            android_hyphenationFrequency={androidHyphenation(fitted.text)}
                        >
                            {fitted.text}
                            {label === undefined ? null : (
                                <>
                                    {gap}
                                    <Text typeRole="cardTitle" color="$onRinging" textDecorationLine="underline">
                                        {label}
                                    </Text>
                                </>
                            )}
                        </ScrollerText>
                    </YStack>
                </PressScale>
            )}
            {range === undefined ? null : (
                <ScrollerText typeRole="body" color="$onRinging">
                    {range}
                </ScrollerText>
            )}
        </YStack>
    );
};
