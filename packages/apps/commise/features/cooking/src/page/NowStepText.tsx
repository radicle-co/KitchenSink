/**
 * @module page/NowStepText — the only line of a step, large, with no tick box (web).
 */
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import type { FC } from 'react';

import type { NowStepTextProps } from './pageProps.js';
import { StepWords } from './StepWords.js';
import { useStepFocus } from './useStepFocus.js';

/**
 * The words of a one-line step.
 *
 * @componentKind orchestration
 */
export const NowStepText: FC<NowStepTextProps> = ({ line }) => {
    const focus = useStepFocus(true);

    return (
        <p
            {...focus}
            tabIndex={-1}
            className={`mb-[calc(1rem-4px)] break-words rounded-md font-display text-step-text text-ink focus:outline-none ${FOCUS_RING_CLASS.offset}`}
        >
            <StepWords text={line.text} time={line.time} typeRole="stepText" />
        </p>
    );
};
