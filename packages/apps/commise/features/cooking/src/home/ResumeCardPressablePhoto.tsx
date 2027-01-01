/**
 * @module home/ResumeCardPressablePhoto — the photo of a recipe that can be opened.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import type { FC, ReactNode } from 'react';

import { ResumeCardPhoto } from './ResumeCardPhoto.js';

/**
 * The photo of a recipe that can be opened. The name's link covers it here, so the press is the link's.
 *
 * @componentKind orchestration
 */
export const ResumeCardPressablePhoto: FC<{ readonly children: ReactNode; readonly onPress: () => void }> = ({
    children,
}) => <ResumeCardPhoto>{children}</ResumeCardPhoto>;
