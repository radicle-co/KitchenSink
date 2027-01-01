import { useBackIntercept } from '@commise/ui/back-intercept';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import type { TimerTrayProps } from './sectionProps.js';

/**
 * The open section: its heading and its rows, one under the other. It takes Back while it is open.
 *
 * @pattern Adapter — the Back of the phone closes the section
 * @componentKind orchestration
 */
export const TimerTray: FC<TimerTrayProps> = ({ onClose, children }) => {
    // The open tray takes Back itself: the leave handler above the screen can register later and win (KTD14).
    useBackIntercept(() => {
        onClose();

        return true;
    });

    return (
        <YStack testID="timer-tray" minHeight={0} flexShrink={1}>
            {children}
        </YStack>
    );
};
