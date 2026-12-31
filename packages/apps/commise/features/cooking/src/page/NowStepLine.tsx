/**
 * @module page/NowStepLine — one line of a step of several, as the web checkbox the cook ticks: large while it is the
 * current line, small otherwise.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { pageClass } from './pageLayout.js';
import type { NowStepLineProps } from './pageProps.js';
import { StepWords } from './StepWords.js';
import { useStepFocus } from './useStepFocus.js';

/** The narrowest row beside the box: a 320 px page less its sides, a classic scrollbar, and the box's column and gap
 * at 200% text. */
const ROW_BESIDE_BOX_PX = 320 - 2 * 16 - 20 - (2 * 24 + 8);

/**
 * A tickable line.
 *
 * @componentKind orchestration
 */
export const NowStepLine: FC<NowStepLineProps> = ({ line, stepCount, onToggle }) => {
    const focus = useStepFocus(line.current);

    return (
        <button
            {...focus}
            type="button"
            role="checkbox"
            aria-checked={line.ticked}
            aria-label={line.text}
            onClick={onToggle}
            className={`flex min-h-[48px] items-start rounded-md py-[8px] text-start ${pageClass(stepCount).tickRow} ${PRESS_FILL_CLASS.pointer} ${FOCUS_RING_CLASS.inset}`}
        >
            {/* A column that grows with the text, so a small box and a large one give their words the same start. */}
            <span className="flex w-[1.5rem] shrink-0 justify-center">
                <CheckBoxGlyph checked={line.ticked} textRole={line.current ? 'stepText' : 'body'} />
            </span>
            <span
                className={`min-w-0 flex-1 break-words ${line.current ? 'font-display text-step-text' : 'font-body text-body'} ${line.ticked || !line.current ? 'text-ink-muted' : 'text-ink'}`}
            >
                <StepWords
                    text={line.text}
                    time={line.time}
                    typeRole={line.current ? 'stepText' : 'body'}
                    rowPx={ROW_BESIDE_BOX_PX}
                />
            </span>
        </button>
    );
};
