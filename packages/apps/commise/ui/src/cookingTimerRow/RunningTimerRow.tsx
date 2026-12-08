/**
 * @module @commise/ui/cooking-timer-row — the web Running timer row: the body nested as children, then Pause then Cancel.
 * Every string comes from the caller, already localised. The frame has no role and no name of its own and is not a live
 * region: the controls and the body name themselves.
 *
 * Presentational: props → JSX.
 *
 * @pattern Composite — the row is the frame, and the caller nests its body inside
 * @componentKind render
 */
import type { FC } from 'react';

import { IconButton } from '../iconButton/IconButton.js';
import type { RunningTimerRowProps } from './props.js';
import { TIMER_ROW_FRAME_CLASS } from './timerRowFrameClass.js';

/** The Running row. */
export const RunningTimerRow: FC<RunningTimerRowProps> = ({ pause, cancel, children }) => (
    <div className={TIMER_ROW_FRAME_CLASS}>
        {children}
        <IconButton
            icon="pause"
            accessibilityLabel={pause.label}
            onPress={pause.onPress}
            {...(pause.focusId === undefined ? {} : { focusId: pause.focusId })}
        />
        <IconButton
            icon="x"
            accessibilityLabel={cancel.label}
            onPress={cancel.onPress}
            {...(cancel.focusId === undefined ? {} : { focusId: cancel.focusId })}
        />
    </div>
);
