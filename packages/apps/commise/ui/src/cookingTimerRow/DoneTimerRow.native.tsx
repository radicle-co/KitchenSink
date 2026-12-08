/**
 * @module @commise/ui/cooking-timer-row — the native Done timer row: the body nested as children, then Stop alone.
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
import type { DoneTimerRowProps } from './props.js';
import { TimerRowFrame } from './TimerRowFrame.native.js';

/** The Done row. */
export const DoneTimerRow: FC<DoneTimerRowProps> = ({ stop, children }) => (
    <TimerRowFrame>
        {children}
        <IconButton
            icon="x"
            accessibilityLabel={stop.label}
            onPress={stop.onPress}
            {...(stop.focusId === undefined ? {} : { focusId: stop.focusId })}
        />
    </TimerRowFrame>
);
