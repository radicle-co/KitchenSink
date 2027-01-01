import { Button } from '@commise/ui/button';
import { FadingScroller, ScrollerArea } from '@commise/ui/fading-scroller';
import type { FC } from 'react';

import { GrabBar } from './GrabBar.js';
import type { TimerTrayProps } from './sectionProps.js';
import { TIMER_TRAY_HEADING_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';
import { useTrayPull } from './useTrayPull.js';

/**
 * The open section: its heading, which can be pulled down to close it, and the rows, which scroll.
 *
 * @componentKind orchestration
 */
export const TimerTray: FC<TimerTrayProps> = ({ heading, close, maxHeight, children }) => (
    <div className="flex min-h-0 flex-col gap-[8px] pt-[12px]" style={{ maxHeight }}>
        <div className="flex touch-none flex-col gap-[12px] px-[16px]" {...useTrayPull('down', close.onPress)}>
            <GrabBar fill="lineControl" />
            <div className="flex items-center justify-between gap-[12px]">
                <h2
                    tabIndex={-1}
                    className="text-card-title text-ink"
                    {...useTimerFocus<HTMLHeadingElement>(TIMER_TRAY_HEADING_FOCUS_ID)}
                >
                    {heading}
                </h2>
                <Button variant="soft" size="mdSnug" onPress={close.onPress}>
                    {close.label}
                </Button>
            </div>
        </div>
        <FadingScroller label={heading}>
            <ScrollerArea ground="paperRaised">
                <div className="flex flex-col gap-[12px] px-[16px] pb-[8px]">{children}</div>
            </ScrollerArea>
        </FadingScroller>
    </div>
);
