'use client';

/**
 * @module home/OpenResumeCard — a card that can be continued.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { useMessages } from '@commise/i18n/react';
import { ActionMenu } from '@commise/ui/action-menu';
import { fillTemplate } from '@commise/i18n';
import type { FC, ReactNode } from 'react';

import { homeResumeMessages } from './messages.js';
import { ResumeCardFooter } from './ResumeCardFooter.js';
import { ResumeCardFrame } from './ResumeCardFrame.js';
import { ResumeCardMenuSlot } from './ResumeCardMenuSlot.js';
import { ResumeCardTimer } from './ResumeCardTimer.js';
import { ResumeContinue } from './ResumeContinue.js';
import type { ResumeCardProps } from './resumeCardProps.js';

/**
 * A card that can be continued: its menu, its face, the timer and "Continue". One component for every face, so the card's
 * controls and the focus on them stay when the read answers.
 *
 * @componentKind orchestration
 */
export const OpenResumeCard: FC<ResumeCardProps & { readonly title?: string; readonly children: ReactNode }> = ({
    data: { timer, endLabel, focusRequested },
    title,
    cookHref,
    onContinue,
    onEnd,
    onFocusRequestHandled,
    children,
}) => {
    const copy = useMessages(homeResumeMessages);
    const named = (template: string, unnamed: string): string =>
        title === undefined ? unnamed : fillTemplate(template, { recipe: title });

    return (
        <ResumeCardFrame>
            <ResumeCardMenuSlot>
                <ActionMenu
                    appearance="disc"
                    triggerLabel={named(copy.actionsA11y, copy.actionsA11yUnnamed)}
                    title={title ?? copy.unnamed}
                    closeLabel={copy.close}
                    items={[]}
                    destructiveItem={{ id: 'end', label: endLabel, onSelect: onEnd }}
                    focusRequested={focusRequested}
                    onFocusRequestHandled={onFocusRequestHandled}
                />
            </ResumeCardMenuSlot>
            {children}
            {timer === undefined ? null : <ResumeCardTimer timer={timer} />}
            <ResumeCardFooter>
                <ResumeContinue
                    href={cookHref}
                    onPress={onContinue}
                    accessibilityLabel={named(copy.continueA11y, copy.continueA11yUnnamed)}
                    full={copy.continueCooking}
                    short={copy.continueShort}
                />
            </ResumeCardFooter>
        </ResumeCardFrame>
    );
};
