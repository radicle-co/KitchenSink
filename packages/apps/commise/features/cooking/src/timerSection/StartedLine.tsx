import { BUTTON_GLYPH_SIZE, SNUG_LARGE_HEIGHT_CLASS } from '@commise/ui/button';
import { ScrollerControl } from '@commise/ui/fading-scroller';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import type { StartedLineProps } from './sectionProps.js';
import { TIMER_STARTED_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

/**
 * What stands where Start stood: its place, size and line, so that nothing moves. It takes the focus Start had.
 *
 * @pattern Composite — nests the clock and the words where Start stood
 * @componentKind orchestration
 */
export const StartedLine: FC<StartedLineProps> = ({ words, spoken, icon }) => (
    <ScrollerControl>
        <div
            role="group"
            tabIndex={-1}
            aria-label={spoken}
            className={`flex w-full max-w-[360px] items-center justify-center gap-[8px] rounded-full text-card-title text-on-action-soft ${SNUG_LARGE_HEIGHT_CLASS} ${FOCUS_RING_CLASS.offset}`}
            {...useTimerFocus(TIMER_STARTED_FOCUS_ID)}
        >
            {icon === undefined ? null : (
                <Icon name={icon} size={BUTTON_GLYPH_SIZE} scaleWith={{ role: 'cardTitle' }} />
            )}
            {words}
        </div>
    </ScrollerControl>
);
