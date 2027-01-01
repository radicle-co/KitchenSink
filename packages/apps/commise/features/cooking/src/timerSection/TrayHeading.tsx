import { Button } from '@commise/ui/button';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import type { FC } from 'react';

import type { TrayHeadingProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

/**
 * The row of the open section's heading and Close.
 *
 * @pattern Composite — nests the heading and the Close button
 * @componentKind orchestration
 */
export const TrayHeading: FC<TrayHeadingProps> = ({ heading, close, closeBleed }) => (
    <div className="flex min-h-[48px] items-center justify-between gap-[12px]">
        <h2
            tabIndex={-1}
            className={`rounded-sm text-card-title text-ink-soft focus:outline-none ${FOCUS_RING_CLASS.offset}`}
            {...useTimerFocus(TIMER_TRAY_HEADING_FOCUS_ID)}
        >
            {heading}
        </h2>
        {/* The word ends on the section's edge, so the button's own pad hangs outside it (D201). */}
        <div className="me-[-12px]" style={{ marginBlock: -closeBleed }}>
            <Button variant="ghost" size="mdSnug" onPress={close.onPress}>
                {close.label}
            </Button>
        </div>
    </div>
);
