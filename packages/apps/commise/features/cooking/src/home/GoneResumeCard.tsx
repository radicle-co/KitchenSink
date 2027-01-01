'use client';

/**
 * @module home/GoneResumeCard — the unavailable card.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { homeResumeMessages } from './messages.js';
import { ResumeCardFooter } from './ResumeCardFooter.js';
import { ResumeCardFrame } from './ResumeCardFrame.js';
import { ResumeCardGone } from './ResumeCardGone.js';
import { ResumeCardNoPhoto } from './ResumeCardNoPhoto.js';
import { ResumeCardPhoto } from './ResumeCardPhoto.js';
import { ResumeEnd } from './ResumeEnd.js';
import type { ResumeCardProps } from './resumeCardProps.js';

/**
 * The recipe can no longer be cooked: only End is left.
 *
 * @componentKind orchestration
 */
export const GoneResumeCard: FC<ResumeCardProps> = ({
    data: { endLabel, shortEnd, focusRequested },
    onEnd,
    onFocusRequestHandled,
}) => {
    const copy = useMessages(homeResumeMessages);

    return (
        <ResumeCardFrame>
            <ResumeCardPhoto>
                <ResumeCardNoPhoto />
            </ResumeCardPhoto>
            <ResumeCardGone name={copy.unnamed} line={copy.unavailable} />
            <ResumeCardFooter>
                <ResumeEnd
                    full={endLabel}
                    short={shortEnd.label}
                    lastShort={shortEnd.lastLabel}
                    shortSpoken={shortEnd.accessibilityLabel}
                    onPress={onEnd}
                    focusRequested={focusRequested}
                    onFocusRequestHandled={onFocusRequestHandled}
                />
            </ResumeCardFooter>
        </ResumeCardFrame>
    );
};
