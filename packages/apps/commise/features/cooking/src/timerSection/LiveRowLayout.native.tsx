import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { XStack, YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.js';
import { isNarrowestPage, isNarrowPage } from './narrowPage.js';
import type { LiveRowLayoutProps } from './sectionProps.js';
import { timeParts } from './timeParts.js';
import { TimerLine } from './TimerLine.native.js';

/** The column of the time at 100% text (6.25rem). */
const TIME_COLUMN_PX = 100;

/**
 * A live row: the time in its own column, who the timer is, its buttons, and its line under them. On a narrow page the
 * words take the first line, and the time and the buttons the second.
 *
 * @pattern Policy — the room decides which of the two arrangements
 * @componentKind orchestration
 */
export const LiveRowLayout: FC<LiveRowLayoutProps> = ({
    time,
    timeInk,
    name,
    line,
    spoken,
    fraction,
    fill,
    children,
}) => {
    // The page less its safe areas, which the raw window still holds.
    const { width, scale } = useCookingRoom();
    const narrow = isNarrowPage(width, scale);
    const unitRole = isNarrowestPage(width, scale) ? 'stepLabel' : 'timerFigure';
    // The row's spoken name says the time.
    const figure = (
        <Text
            aria-hidden
            typeRole="timerFigure"
            color={timeInk === 'ink' ? '$ink' : '$inkSoft'}
            numberOfLines={1}
            minWidth={TIME_COLUMN_PX * scale}
            flexShrink={0}
            flexGrow={narrow ? 1 : 0}
        >
            {timeParts(time).map((part, index) => (
                <Text
                    key={index}
                    typeRole={part.unit ? unitRole : 'timerFigure'}
                    color={timeInk === 'ink' ? '$ink' : '$inkSoft'}
                >
                    {part.text}
                </Text>
            ))}
        </Text>
    );
    const words = (
        <XStack
            accessible
            aria-label={spoken}
            flexWrap="wrap"
            flexDirection={narrow ? 'row' : 'column'}
            alignItems={narrow ? 'baseline' : 'flex-start'}
            columnGap={Math.ceil(Math.max(16, 12 * scale) / 4) * 4}
            flexGrow={1}
            flexShrink={1}
            flexBasis={narrow ? '100%' : 0}
        >
            <Text typeRole="bodyStrong" color="$ink">
                {name}
            </Text>
            {line === undefined ? null : (
                <Text typeRole="meta" color="$inkMuted">
                    {line}
                </Text>
            )}
        </XStack>
    );

    return (
        <YStack gap="$2">
            {narrow ? (
                <YStack gap={4} marginBottom={4}>
                    {words}
                    <XStack alignItems="center" gap="$3">
                        {figure}
                        {children}
                    </XStack>
                </YStack>
            ) : (
                <XStack alignItems="center" gap="$3">
                    {figure}
                    {words}
                    {children}
                </XStack>
            )}
            <TimerLine fraction={fraction} fill={fill} />
        </YStack>
    );
};
