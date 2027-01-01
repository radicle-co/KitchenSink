/**
 * @module page/ComingSteps — the steps after the current one (web). The server knows no window, so both the later steps
 * and the phone's second step are drawn, and CSS shows one.
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { PAGE_CLASS, pageClass } from './pageLayout.js';
import { pageMessages } from './pageMessages.js';
import type { ComingStepsProps } from './pageProps.js';
import type { ComingStepView } from './pageView.js';
import { StepWords } from './StepWords.js';

interface BlockProps {
    readonly step: ComingStepView;
    readonly heading: string;
    readonly typeRole: 'body' | 'meta';
}

const Block: FC<BlockProps> = ({ step, heading, typeRole }) => (
    <div className="flex flex-col gap-[8px]">
        <p className="font-display text-step-label text-ink-muted">
            <span className="text-on-action-soft">{fillTemplate(heading, { n: step.number })}</span>
            {step.time === undefined ? null : ` · ${step.time}`}
        </p>
        {/* The position is a line’s identity: two lines can hold the same words, and a step’s lines never move. */}
        {Array.from(step.lines.entries(), ([position, line]) => (
            <p
                key={position}
                className={`break-words text-ink-soft ${typeRole === 'body' ? 'text-body' : 'text-meta'}`}
            >
                <StepWords text={line} time={undefined} typeRole={typeRole} />
            </p>
        ))}
    </div>
);

/**
 * The coming steps.
 *
 * @componentKind orchestration
 */
export const ComingSteps: FC<ComingStepsProps> = ({ coming: { next, later, afterOnPhone }, stepCount, lastWords }) => {
    const copy = useMessages(pageMessages);

    return (
        <div className={`flex flex-col gap-[16px] pt-[24px] ${pageClass(stepCount).coming}`}>
            {next === undefined ? null : <Block step={next} heading={copy.thenStep} typeRole="body" />}
            {later.length === 0 ? null : (
                <div className={PAGE_CLASS.flows}>
                    <div className="flex flex-col gap-[16px]">
                        {later.map((step, index) => (
                            <Block
                                key={step.number}
                                step={step}
                                heading={index === 0 ? copy.afterThat : copy.laterStep}
                                typeRole="meta"
                            />
                        ))}
                    </div>
                </div>
            )}
            {afterOnPhone === undefined ? null : (
                <div className={PAGE_CLASS.phoneOnly}>
                    <Block step={afterOnPhone} heading={copy.afterThat} typeRole="meta" />
                </div>
            )}
            {lastWords === undefined ? null : <p className="text-body text-ink-soft">{lastWords}</p>}
        </div>
    );
};
