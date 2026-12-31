/**
 * @module page/NowStepLine — one line of a step of several, as the web checkbox the cook ticks: large while it is the
 * current line, small otherwise.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import type { NowStepLineProps } from './pageProps.js';
import { StepWords } from './StepWords.js';

/**
 * A tickable line.
 *
 * @componentKind render
 */
export const NowStepLine: FC<NowStepLineProps> = ({ line, onToggle }) => (
    <button
        type="button"
        role="checkbox"
        aria-checked={line.ticked}
        aria-label={line.text}
        onClick={onToggle}
        className={`flex min-h-12 w-full items-start gap-2 rounded-md text-start ${PRESS_FILL_CLASS.pointer} ${FOCUS_RING_CLASS.inset}`}
    >
        <CheckBoxGlyph checked={line.ticked} textRole={line.current ? 'stepText' : 'body'} />
        <span
            className={`min-w-0 flex-1 break-words ${line.current ? 'font-display text-step-text' : 'font-body text-body'} ${line.ticked ? 'text-ink-muted' : 'text-ink'}`}
        >
            <StepWords text={line.text} time={line.time} typeRole={line.current ? 'stepText' : 'body'} />
        </span>
    </button>
);
