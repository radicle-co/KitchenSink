import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { Icon } from '@commise/ui/icon';
import { Surface } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { GrabBar } from './GrabBar.js';
import type { DoneBarProps } from './sectionProps.js';
import { useBarButton } from './useBarButton.js';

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
            className={`flex w-full flex-col gap-[12px] p-[16px] text-start ${FOCUS_RING_CLASS.inset}`}
            {...useBarButton()}
        >
            <GrabBar fill="onRinging" />
            <span className="flex w-full items-center gap-[12px]">
                <span className="flex size-[48px] shrink-0 items-center justify-center rounded-full bg-on-ringing text-on-ringing-fill">
                    <Icon name="bell" />
                </span>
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
