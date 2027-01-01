import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { Surface } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import { GrabBar } from './GrabBar.js';
import { RingingBell } from './RingingBell.js';
import type { DoneBarProps } from './sectionProps.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

/**
 * The closed section of a timer that is done or ringing: one button on the amber, with the bell at the far left.
 *
 * @componentKind render
 */
export const DoneBar: FC<DoneBarProps> = ({ name, doneWord, lines, children, spoken, onPress }) => (
    <Surface tone="ringing" className="rounded-t-[24px]">
        <button
            type="button"
            aria-expanded={false}
            aria-label={spoken}
            onClick={onPress}
            className={`flex w-full flex-col gap-[12px] py-[16px] text-start ${PAGE_CLASS.section} ${FOCUS_RING_CLASS.inset}`}
            {...useTimerFocus<HTMLButtonElement>(TIMER_SECTION_FOCUS_ID)}
        >
            <GrabBar fill="onRinging" />
            <span className="flex w-full items-center gap-[12px]">
                <RingingBell />
                <span className="flex min-w-0 grow flex-col">
                    <span className="flex flex-wrap items-baseline gap-x-[8px]">
                        <span className="break-words font-display text-timer-figure">{name}</span>
                        {doneWord === undefined ? null : (
                            <span className="font-display text-card-title">{doneWord}</span>
                        )}
                        <span className="ms-auto">{children}</span>
                    </span>
                    {lines.map((line) => (
                        <span key={line} className="break-words text-body font-semibold">
                            {line}
                        </span>
                    ))}
                </span>
            </span>
        </button>
    </Surface>
);
