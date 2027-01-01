/**
 * @module CookingStateNotice — the native cooking notices: the load error, no steps and recipe gone, drawn as the end
 * page draws its words (D203). The title is the alert. The ways out stand in the dock (R33).
 */
import { LiveRegion } from '@commise/ui/live-region';
import { ScrollerText } from '@commise/ui/scroller-text';
import type { FC } from 'react';

import { CookingEndFrame } from './page/CookingEndFrame.native.js';
import type { CookingStateNoticeProps } from './page/dockProps.js';

/**
 * The native cooking notice.
 *
 * @componentKind orchestration
 */
export const CookingStateNotice: FC<CookingStateNoticeProps> = ({ title, body }) => (
    <CookingEndFrame label={title}>
        <LiveRegion politeness="assertive" typeRole="largeTitle" tone="ink">
            {title}
        </LiveRegion>
        {body === undefined ? null : (
            <ScrollerText typeRole="body" color="$inkSoft">
                {body}
            </ScrollerText>
        )}
    </CookingEndFrame>
);
