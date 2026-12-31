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
import { Platform } from 'react-native';
import { XStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { textWidths } from './pageLayout.js';
import type { NowStepLineProps } from './pageProps.js';
import { StepWords } from './StepWords.native.js';

/** The space between the box and the words, as a token and in points. */
const GAP = { token: '$2', px: 8 } as const;

/**
 * A tickable line.
 *
 * @pattern Strategy — `fitRow` picks the hanging or the inline layout
 *
 * @componentKind orchestration
 */
export const NowStepLine: FC<NowStepLineProps> = ({ line: { text, time, current, ticked }, onToggle }) => {
    const room = useCookingRoom();
    const role = current ? 'stepText' : 'body';
    const fitted = fitRow(text, textWidths(room).now, role, room.scale, GAP.px);

    return (
        <PressScale
            accessibilityRole="checkbox"
            accessibilityLabel={text}
            checked={ticked}
            width="fill"
            onPress={onToggle}
        >
            <XStack minHeight={touchFloor()} gap={GAP.token} alignItems="flex-start" paddingVertical="$2">
                {fitted.hanging ? <CheckBoxGlyph checked={ticked} textRole={fitted.typeRole} /> : null}
                <ScrollerText
                    typeRole={fitted.typeRole}
                    color={ticked ? '$inkMuted' : '$ink'}
                    flex={1}
                    android_hyphenationFrequency={androidHyphenation(fitted.text)}
                >
                    {/* iOS takes the line height from the first character; Android loses its hyphens with one. */}
                    {!fitted.hanging && Platform.OS === 'ios' ? ZERO_WIDTH_SPACE : null}
                    {fitted.hanging ? null : (
                        <XStack width={boxRoomAt(fitted.typeRole, room.scale, GAP.px)} height={1} />
                    )}
                    <StepWords text={text} drawn={fitted.text} time={time} typeRole={fitted.typeRole} />
                </ScrollerText>
                {fitted.hanging ? null : (
                    <XStack position="absolute" top="$2" left={0}>
                        <CheckBoxGlyph checked={ticked} textRole={fitted.typeRole} />
                    </XStack>
                )}
            </XStack>
        </PressScale>
    );
};
