/**
 * @module home/ResumeEnd — the unavailable card's End button.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { ResumeEndProps } from './resumeCardClasses.js';

/**
 * "End this session", or "End session" where that does not fit the card (D213).
 *
 * @componentKind orchestration
 */
export const ResumeEnd: FC<ResumeEndProps> = ({ full, short, lastShort, shortSpoken, ...button }) => (
    <Button variant="secondary" {...button}>
        <span className="@[20.125rem]:hidden">
            <span aria-hidden="true" className="hidden @[9rem]:inline">
                {short}
            </span>
            <span aria-hidden="true" className="@[9rem]:hidden">
                {lastShort}
            </span>
            <span className="sr-only">{shortSpoken}</span>
        </span>
        <span className="hidden @[20.125rem]:inline">{full}</span>
    </Button>
);
