/**
 * @module page/NowStepText (native) — the words of a step of one line, fitted to the room.
 *
 * @pattern Policy — `fitLine` sizes and breaks the words
 */
import { androidHyphenation, fitLine } from '@commise/ui/line-fit';
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';
import { View } from 'react-native';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { stepSpaceAbove, textWidths } from './pageLayout.js';
import type { NowStepTextProps } from './pageProps.js';
import { StepWords } from './StepWords.native.js';
import { useStepFocus } from './useStepFocus.native.js';

/** The step's own gap, which already stands under the words. */
const STEP_GAP = 8;

/**
 * A one-line step.
 *
 * @componentKind orchestration
 */
export const NowStepText: FC<NowStepTextProps> = ({ line: { text, time }, stepCount }) => {
    const room = useCookingRoom();
    const node = useStepFocus(true);
    const fitted = fitLine(text, textWidths(room, stepCount).now, 'stepText', room.scale);

    return (
        <YStack marginBottom={stepSpaceAbove(room) - STEP_GAP}>
            <View ref={node} accessible accessibilityLabel={text}>
                <ScrollerText
                    typeRole={fitted.typeRole}
                    color="$ink"
                    android_hyphenationFrequency={androidHyphenation(fitted.text)}
                >
                    <StepWords text={text} drawn={fitted.text} time={time} typeRole={fitted.typeRole} />
                </ScrollerText>
            </View>
        </YStack>
    );
};
