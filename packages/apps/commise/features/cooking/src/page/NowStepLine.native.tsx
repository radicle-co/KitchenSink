/**
 * @module page/NowStepLine (native) — one line of a step of several, as the checkbox the cook ticks. It is named by the
 * cook's words, because the words drawn may hold break points. Where the column beside the box is too narrow the words
 * start under it, and an empty view holds the box's place on the first line.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { touchFloor } from '@commise/ui/layout';
import { androidHyphenation, boxRoomAt, fitRow, ZERO_WIDTH_SPACE } from '@commise/ui/line-fit';
import { PressScale } from '@commise/ui/press-scale';
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';
import { Platform, View } from 'react-native';
import { XStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageEdges, textWidths } from './pageLayout.js';
import type { NowStepLineProps } from './pageProps.js';
import { StepWords } from './StepWords.native.js';
import { useStepFocus } from './useStepFocus.native.js';

/** The box's column at the default text size. It grows with the text, so every box gives its words the same start. */
const BOX_COLUMN = 24;

/** The least space between the box and the words. */
const LEAST_GAP = 8;

/**
 * A tickable line.
 *
 * @pattern Strategy — `fitRow` picks the hanging or the inline layout
 *
 * @componentKind orchestration
 */
export const NowStepLine: FC<NowStepLineProps> = ({ line: { text, time, current, ticked }, stepCount, onToggle }) => {
    const room = useCookingRoom();
    const role = current ? 'stepText' : 'body';
    const { pull } = pageEdges(room, stepCount);
    const column = BOX_COLUMN * room.scale;
    const gap = Math.max(LEAST_GAP, pull - column);
    // `boxRoomAt` counts the box and a gap, so the column's spare width goes in with the gap.
    const boxGap = column + gap - boxRoomAt(role, room.scale, 0);
    const fitted = fitRow(text, textWidths(room, stepCount).now + pull, role, room.scale, boxGap);
    const node = useStepFocus(current);
    const box = (
        <XStack width={column} justifyContent="center">
            <CheckBoxGlyph checked={ticked} textRole={fitted.typeRole} />
        </XStack>
    );

    return (
        <View ref={node} collapsable={false}>
            <PressScale
                accessibilityRole="checkbox"
                accessibilityLabel={text}
                checked={ticked}
                width="fill"
                onPress={onToggle}
            >
                <XStack
                    minHeight={touchFloor()}
                    gap={gap}
                    marginStart={-pull}
                    alignItems="flex-start"
                    paddingVertical="$2"
                >
                    {fitted.hanging ? box : null}
                    <ScrollerText
                        typeRole={fitted.typeRole}
                        color={ticked || !current ? '$inkMuted' : '$ink'}
                        flex={1}
                        android_hyphenationFrequency={androidHyphenation(fitted.text)}
                    >
                        {/* iOS takes the line height from the first character; Android loses its hyphens with one. */}
                        {!fitted.hanging && Platform.OS === 'ios' ? ZERO_WIDTH_SPACE : null}
                        {fitted.hanging ? null : <XStack width={column + gap} height={1} />}
                        <StepWords text={text} drawn={fitted.text} time={time} typeRole={fitted.typeRole} />
                    </ScrollerText>
                    {fitted.hanging ? null : (
                        <XStack position="absolute" top="$2" left={0}>
                            {box}
                        </XStack>
                    )}
                </XStack>
            </PressScale>
        </View>
    );
};
