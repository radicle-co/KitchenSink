/**
 * @module @commise/ui/cooking-timer-row — the native Paused timer row: the body nested as children, then Resume then Cancel.
 * Every string comes from the caller, already localised. The frame has no role and no name of its own and is not a live
 * region: the controls and the body name themselves.
 *
 * Presentational: props → JSX.
 *
 * @pattern Composite — the row is the frame, and the caller nests its body inside
 * @componentKind render
 */
import type { FC } from 'react';

import { IconButton } from '../iconButton/IconButton.native.js';
import type { PausedTimerRowProps } from './props.js';
import { TimerRowFrame } from './TimerRowFrame.native.js';

/** The Paused row. */
export const PausedTimerRow: FC<PausedTimerRowProps> = ({ resume, cancel, children }) => (
    <TimerRowFrame>
        {children}
        <IconButton
            icon="play"
            accessibilityLabel={resume.label}
            onPress={resume.onPress}
            {...(resume.focusId === undefined ? {} : { focusId: resume.focusId })}
        />
        <IconButton
            icon="x"
            accessibilityLabel={cancel.label}
            onPress={cancel.onPress}
            {...(cancel.focusId === undefined ? {} : { focusId: cancel.focusId })}
        />
    </TimerRowFrame>
);
