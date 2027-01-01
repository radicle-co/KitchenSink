import type { FC, ReactNode } from 'react';

import { Frame } from './resumeCardStyles.native.js';

/**
 * @componentKind render
 */
export const ResumeCardFrame: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <Frame level="md">{children}</Frame>
);
