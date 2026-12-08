/**
 * @module @commise/ui/cooking-timer-row — the web Done timer row: the body nested as children, then Stop alone.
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
import type { DoneTimerRowProps } from './props.js';
import { TIMER_ROW_FRAME_CLASS } from './timerRowFrameClass.js';

/** The Done row. */
export const DoneTimerRow: FC<DoneTimerRowProps> = ({ stop, children }) => (
    <div className={TIMER_ROW_FRAME_CLASS}>
        {children}
        <IconButton
            icon="x"
            accessibilityLabel={stop.label}
            onPress={stop.onPress}
            {...(stop.focusId === undefined ? {} : { focusId: stop.focusId })}
        />
    </div>
);
