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
            <span aria-hidden="true" className="hidden @[8.5rem]:inline">
                {short}
            </span>
            <span aria-hidden="true" className="@[8.5rem]:hidden">
                {lastShort}
            </span>
            <span className="sr-only">{shortSpoken}</span>
        </span>
        <span className="hidden @[20.125rem]:inline">{full}</span>
    </Button>
);
