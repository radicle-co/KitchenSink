/**
 * @module home/ResumeCardPressablePhoto — the photo of a recipe that can be opened.
 *
 * @pattern Decorator — adds the press to `ResumeCardPhoto`
 */
import { PressScale } from '@commise/ui/press-scale';
import type { FC, ReactNode } from 'react';

import { ResumeCardPhoto } from './ResumeCardPhoto.js';

/**
 * The photo of a recipe that can be opened. A native link cannot cover the card, so the photo opens it too.
 *
 * @componentKind orchestration
 */
export const ResumeCardPressablePhoto: FC<{ readonly children: ReactNode; readonly onPress: () => void }> = ({
    children,
    onPress,
}) => (
    <ResumeCardPhoto>
        <PressScale onPress={onPress}>{children}</PressScale>
    </ResumeCardPhoto>
);
