/**
 * @module page/PreviousStep — the step before, small and ticked, above the current step (desktop).
 *
 * @pattern Policy — `pageLayout` gives the margin of a recipe by its step count
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { gapCss } from '@commise/ui/gap';
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import { pageClass } from './pageLayout.js';
import { pageMessages } from './pageMessages.js';
import type { PreviousStepProps } from './pageProps.js';
import { StepWords } from './StepWords.js';

/**
 * The step before: its first line, so the current step leads (R1).
 *
 * @componentKind orchestration
 */
export const PreviousStep: FC<PreviousStepProps> = ({ step, stepCount }) => {
    const copy = useMessages(pageMessages);

    // A section gap grows with the words (D203), through the house rule rather than a rem class (D192).
    return (
        <div
            className={`relative ${pageClass(stepCount).previous}`}
            style={{ paddingBottom: gapCss('section', 'stepText') }}
        >
            {/* As high as a body line, so the tick stands on the middle of the first line. */}
            <span className={`absolute flex h-[1.5rem] items-center ${pageClass(stepCount).number}`}>
                <Icon name="check" size={16} tone="inkMuted" />
            </span>
            <p className="break-words text-body text-ink-muted">
                <span className="sr-only">{fillTemplate(copy.laterStep, { n: step.number })}</span>{' '}
                <StepWords text={step.lines.slice(0, 1).join(' ')} time={undefined} typeRole="body" />
            </p>
        </div>
    );
};
