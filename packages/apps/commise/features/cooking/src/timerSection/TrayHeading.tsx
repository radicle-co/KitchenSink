import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import { GrabBar } from './GrabBar.js';
import type { TrayHeadingProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';
import { useTrayPull } from './useTrayPull.js';

/**
 * The heading of the open section, which can be pulled down to close it.
 *
 * @componentKind orchestration
 */
export const TrayHeading: FC<TrayHeadingProps> = ({ heading, close, closeBleed }) => (
    <div className={`flex touch-none flex-col pt-[8px] ${PAGE_CLASS.section}`} {...useTrayPull('down', close.onPress)}>
        <GrabBar fill="lineControl" />
        <div className="flex min-h-[max(48px,1.5rem+16px)] items-center justify-between gap-[12px]">
            <h2
                tabIndex={-1}
                className="text-card-title text-ink-soft"
                {...useTimerFocus<HTMLHeadingElement>(TIMER_TRAY_HEADING_FOCUS_ID)}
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
    </div>
);
