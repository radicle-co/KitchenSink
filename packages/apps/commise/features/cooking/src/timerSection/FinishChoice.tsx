import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import type { FC } from 'react';

import type { FinishChoiceProps } from './sectionProps.js';
import { TIMER_FINISH_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

/**
 * What Finish asks while timers of this recipe are not stopped: the words over the buttons.
 *
 * @componentKind render
 */
export const FinishChoice: FC<FinishChoiceProps> = ({ words, children }) => (
    <div className="flex flex-col gap-[8px]">
        <h2
            tabIndex={-1}
            className={`rounded-md text-body-strong text-ink focus:outline-none ${FOCUS_RING_CLASS.offset}`}
            {...useTimerFocus(TIMER_FINISH_FOCUS_ID)}
        >
            {words}
        </h2>
        {children}
    </div>
);
