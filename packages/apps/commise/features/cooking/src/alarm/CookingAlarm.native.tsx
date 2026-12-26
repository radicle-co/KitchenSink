/**
 * @module CookingAlarm.native — the phone alarm dialog: a full-screen inverse sheet that only the Stop and + time
 * buttons close. Android Back, the VoiceOver escape and every swipe do nothing (designer D104): a ring is not
 * something the cook may dismiss without choosing what happens to the timer.
 *
 * Its words are ONE reading group the cursor lands on (D113), and Stop alarm is the next element, except in a short
 * window, where the "Not yet?" line ends the words and comes between them (D123). In portrait the words scroll above
 * Stop and the add buttons; wider than tall, short and at least 560 wide, they take the start side and the actions
 * the end side (D114, D123).
 * Short, the words read headline, timer name, body, range note, rang part (D128); not short, the whole overline comes
 * first. The group's label is the host's in both.
 * The layout is a state of the window, read here. It tells its host when a ring is on screen so the cursor can move to
 * the group. When it has gone, it tells the host (`onFocusLost`), which decides where the cursor goes: there is
 * no snapshot to return to, and `FullScreenSheet` reports no dismissal on Android.
 *
 * @pattern Decorator over `FullScreenSheet`, which owns the modal window and its safe-area padding
 */
import { Button } from '@commise/ui/button';
import { DialogActions } from '@commise/ui/dialog-actions';
import { useFocusTarget } from '@commise/ui/focus-request';
import { FullScreenSheet } from '@commise/ui/full-screen-sheet';
import { isAlarmShort, isAlarmTwoColumn, mediumSecondaryButtonHeight } from '@commise/ui/layout';
import { moveScreenReaderFocus, useScreenReaderFocusOnSignal } from '@commise/ui/screen-reader-focus';
import { Text } from '@commise/ui/text';
import { useEffect, useEffectEvent, type FC } from 'react';
import type { TamaguiElement } from 'tamagui';
import { useWindowDimensions } from 'react-native';
import { ScrollView, XStack, YStack } from 'tamagui';

import { ALARM_FOCUS_ID } from '../cookingFocusIds.js';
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
 * @componentKind orchestration
 */
export const CookingAlarm: FC<CookingAlarmProps> = ({
    overline,
    timerName,
    rang,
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
    onFocusLost,
    occurrence,
    groupLabel,
}) => {
    // @sideEffect The cleanup runs after the commit that removed the window, not in the press that asked for it. The
    // window's own dismiss animation may still be playing; how the cursor behaves then is for a device to show. The
    // event reads the host's latest callback, and it is not called while the dialog stays up for the next ringing
    // timer (the same element then takes its words).
    const lost = useEffectEvent(onFocusLost);
    // The group takes the reading cursor, not Stop: the cook hears what rang, then the next element (Stop, or the short
    // window's "Not yet?" line first, D123). The ref is the one the cursor move needs; React Native has no declarative
    // form of it. The first ring's move is `onShow`'s, through the host's focus request; each next ring (the dialog
    // stays up, the occurrence advances) moves the cursor here.
    const groupRef = useScreenReaderFocusOnSignal<TamaguiElement>(occurrence);

    useFocusTarget(ALARM_FOCUS_ID, () => {
        moveScreenReaderFocus(groupRef.current);

        return false;
    });

    useEffect(
        () => () => {
            lost();
        },
        [],
    );

    // Two-column (D123): the words take the start side and the actions the end side; otherwise one column. A state of
    // the window, read here: no prop selects the layout (D114).
    const { width, height, fontScale } = useWindowDimensions();
    const twoColumn = isAlarmTwoColumn(width, height, fontScale);
    // Short, the words take the short order (D128) and the "Not yet?" line ends them and scrolls with them (D123).
    const short = isAlarmShort(height, fontScale);
    const notYetLine = <Text typeRole="meta">{notYet}</Text>;
    const group = (
        <YStack ref={groupRef} accessible aria-label={groupLabel} gap="$4">
            {short ? (
                <YStack gap="$2">
                    <Text typeRole="sectionTitle">{headline}</Text>
                    <Text typeRole="meta">{timerName}</Text>
                </YStack>
            ) : (
                <>
                    <Text typeRole="meta">{overline}</Text>
                    <Text typeRole="sectionTitle">{headline}</Text>
                </>
            )}
            {body === undefined ? null : <Text typeRole="body">{body}</Text>}
            {rangeNote === undefined ? null : <Text typeRole="body">{rangeNote}</Text>}
            {short ? <Text typeRole="meta">{rang}</Text> : null}
        </YStack>
    );
    const stop = (
        <Button variant="primary" size="lg" width="fill" icon="x" onPress={onStop}>
            {stopLabel}
        </Button>
    );
    const more = (
        <YStack gap="$4">
            {short ? null : notYetLine}
            <DialogActions sideBySideFrom={400} shares="equal">
                <Button variant="secondary" width="fill" onPress={onAddFive}>
                    {add5Label}
                </Button>
                <Button variant="secondary" width="fill" onPress={onAddTen}>
                    {add10Label}
                </Button>
            </DialogActions>
        </YStack>
    );

    return (
        <FullScreenSheet
            tone="inverse"
            label={`${headline}. ${overline}`}
            onRequestClose={IGNORE_DISMISS}
            onShow={onShown}
        >
            {twoColumn ? (
                <XStack flex={1} gap="$5">
                    <ScrollView testID="alarm-words" keyboardShouldPersistTaps="handled" flex={1}>
                        <YStack gap="$4">
                            {group}
                            {notYetLine}
                        </YStack>
                    </ScrollView>
                    <YStack flex={1} gap="$4">
                        {stop}
                        <ScrollView
                            testID="alarm-more"
                            keyboardShouldPersistTaps="handled"
                            flexShrink={1}
                            minHeight={mediumSecondaryButtonHeight(fontScale)}
                        >
                            {more}
                        </ScrollView>
                    </YStack>
                </XStack>
            ) : (
                <YStack flex={1} gap="$4">
                    <ScrollView testID="alarm-words" keyboardShouldPersistTaps="handled" flexShrink={1}>
                        <YStack gap="$4">
                            {group}
                            {short ? notYetLine : null}
                        </YStack>
                    </ScrollView>
                    {stop}
                    {more}
                </YStack>
            )}
        </FullScreenSheet>
    );
};
