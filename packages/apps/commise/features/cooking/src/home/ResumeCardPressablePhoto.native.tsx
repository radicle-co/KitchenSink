/**
 * @module home/ResumeCardPressablePhoto — the photo of a recipe that can be opened.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { PressScale } from '@commise/ui/press-scale';
import type { FC, ReactNode } from 'react';

import { ResumeCardPhoto } from './ResumeCardPhoto.js';

/**
 * The photo of a recipe that can be opened: a press on it opens it too.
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
