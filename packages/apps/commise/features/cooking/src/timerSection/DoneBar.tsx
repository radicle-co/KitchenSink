import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { gapCss } from '@commise/ui/gap';
import { Surface } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { PAGE_CLASS } from '../page/pageLayout.js';
import { GrabBar } from './GrabBar.js';
import { RingingBell } from './RingingBell.js';
import type { DoneBarProps } from './sectionProps.js';
import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';
import { useTimerFocus } from './useTimerFocus.js';

const NAME = {
    timerFigure: 'font-display text-timer-figure',
    timerName: 'font-display text-timer-name',
    timerNameNarrow: 'font-display text-timer-name-narrow',
} as const;

/**
 * The closed section of a timer that is done or ringing: one button on the amber, with the bell at the far left.
 *
 * @componentKind render
 */
export const DoneBar: FC<DoneBarProps> = ({ name, nameRole, doneWord, lines, children, spoken, onPress }) => (
    <Surface tone="ringing" className="rounded-t-[24px]">
        <button
            type="button"
            aria-expanded={false}
            aria-label={spoken}
            onClick={onPress}
            className={`flex w-full flex-col gap-[12px] relative text-start ${PAGE_CLASS.section} ${PAGE_CLASS.barAbove} ${PAGE_CLASS.barUnder} ${FOCUS_RING_CLASS.inset}`}
            {...useTimerFocus<HTMLButtonElement>(TIMER_SECTION_FOCUS_ID)}
        >
            <GrabBar fill="onRinging" />
            {/* As high as the running bar's row, gap and line, so nothing moves when a timer rings. */}
            <span className="flex min-h-[calc(max(48px,1.5rem+16px)+17px)] w-full items-center gap-[12px]">
                <RingingBell />
                <span className="flex min-w-0 grow flex-col">
                    <span
                        className="flex flex-wrap items-baseline"
                        style={{ columnGap: `calc(${gapCss('between', 'timerFigure')} / 2)` }}
                    >
                        <span className={`break-words ${NAME[nameRole]}`}>{name}</span>
                        {doneWord === undefined ? null : <span className="text-body-strong">{doneWord}</span>}
                        {children}
                    </span>
                    {lines.map((line) => (
                        <span key={line} className="break-words text-body-strong">
                            {line}
                        </span>
                    ))}
                </span>
            </span>
        </button>
    </Surface>
);
