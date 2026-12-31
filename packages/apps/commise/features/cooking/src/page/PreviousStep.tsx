/**
 * @module page/PreviousStep — the step before, small and ticked, above the current step (desktop).
 */
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import type { PreviousStepProps } from './pageProps.js';
import { StepWords } from './StepWords.js';

/**
 * The step before.
 *
 * @componentKind render
 */
export const PreviousStep: FC<PreviousStepProps> = ({ step }) => (
    <div className="flex gap-4 px-8">
        <Icon name="check" size={16} tone="inkMuted" />
        <div className="min-w-0 flex-1">
            {step.lines.map((line, index) => (
                <p key={index} className="break-words text-meta text-ink-muted">
                    <StepWords text={line} typeRole="meta" />
                </p>
            ))}
        </div>
    </div>
);
