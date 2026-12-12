/**
 * @module CookingAlarm.native — the phone alarm dialog: a full-screen inverse sheet that only the Stop and + time
 * buttons close. Android Back, the VoiceOver escape and every swipe do nothing (designer D104): a ring is not
 * something the cook may dismiss without choosing what happens to the timer.
 *
 * It is named by its headline, then its overline (D109), and tells its host when it is on screen so the reading cursor
 * can move to Stop. When it closes, the host decides where the cursor goes (there is no snapshot to return to).
 *
 * @pattern Decorator over `FullScreenSheet`, which owns the modal window and its safe-area padding
 */
import { Button } from '@commise/ui/button';
import { FullScreenSheet } from '@commise/ui/full-screen-sheet';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { ALARM_STOP_FOCUS_ID } from '../cookingFocusIds.js';
import type { CookingAlarmProps } from './cookingAlarmProps.js';

/**
 * The sheet's one exit is closed on purpose: a dismiss does nothing, so Back, the VoiceOver escape and a swipe cannot
 * leave a ringing timer unhandled (KTD10, D104).
 */
const IGNORE_DISMISS = (): void => undefined;

/**
 * The phone alarm dialog.
 *
 * @param props - The alarm's words and its events.
 * @returns The sheet, always open.
 * @componentKind render
 */
export const CookingAlarm: FC<CookingAlarmProps> = ({
    overline,
    headline,
    body,
    rangeNote,
    notYet,
    stopLabel,
    add5Label,
    add10Label,
    onStop,
    onAddFive,
    onAddTen,
    onShown,
}) => (
    <FullScreenSheet tone="inverse" label={`${headline}. ${overline}`} onRequestClose={IGNORE_DISMISS} onShow={onShown}>
        <YStack gap="$4" flex={1} justifyContent="center">
            <Text typeRole="meta">{overline}</Text>
            <Text typeRole="sectionTitle">{headline}</Text>
            {body === undefined ? null : <Text typeRole="body">{body}</Text>}
            {rangeNote === undefined ? null : <Text typeRole="body">{rangeNote}</Text>}
            <Button variant="primary" size="lg" width="fill" icon="x" focusId={ALARM_STOP_FOCUS_ID} onPress={onStop}>
                {stopLabel}
            </Button>
            <Text typeRole="meta">{notYet}</Text>
            <YStack gap="$3">
                <Button variant="secondary" icon="plus" width="fill" onPress={onAddFive}>
                    {add5Label}
                </Button>
                <Button variant="secondary" icon="plus" width="fill" onPress={onAddTen}>
                    {add10Label}
                </Button>
            </YStack>
        </YStack>
    </FullScreenSheet>
);
