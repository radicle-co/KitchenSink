import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { FinishQuestionProps } from './sectionProps.js';
import { TIMER_FINISH_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

/**
 * What Finish asks while timers of this recipe are not stopped: the words, then Back, stop and keep.
 *
 * @componentKind render
 */
export const FinishQuestion: FC<FinishQuestionProps> = ({ words, back, stop, keep }) => (
    <div className="flex flex-col gap-[8px]">
        <h2
            tabIndex={-1}
            className="text-body-strong text-ink"
            {...useTimerFocus<HTMLHeadingElement>(TIMER_FINISH_FOCUS_ID)}
        >
            {words}
        </h2>
        <div className="flex flex-wrap gap-[8px]">
            <Button variant="soft" size="lgSnug" onPress={back.onPress}>
                {back.label}
            </Button>
            <div data-testid="finish-answers" className="flex flex-wrap gap-[8px]">
                <Button variant="soft" size="lgSnug" onPress={stop.onPress}>
                    {stop.label}
                </Button>
                <Button size="lgSnug" icon={null} onPress={keep.onPress}>
                    {keep.label}
                </Button>
            </div>
        </div>
    </div>
);
