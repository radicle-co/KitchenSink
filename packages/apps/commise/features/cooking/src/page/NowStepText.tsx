/**
 * @module page/NowStepText — the only line of a step, large, with no tick box (web).
 */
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
        <p {...focus} tabIndex={-1} className="break-words font-display text-step-text text-ink focus:outline-none">
            <StepWords text={line.text} time={line.time} typeRole="stepText" />
        </p>
    );
};
