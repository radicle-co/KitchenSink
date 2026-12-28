/**
 * @module @commise/features-account/danger — `EraseConfirmWait` (native): what is said aloud while the confirm action
 * waits, and when the wait is over. The visible line is `EraseConfirmWaitLine`. The words are spoken by one hidden
 * region in the content, mounted and empty before there is anything to say: Android speaks only a change of a region
 * that exists, and the footer mounts again when it moves into the scroller.
 */
import { LiveRegion } from '@commise/ui/live-region';
import type { FC } from 'react';
import type { ConfirmWaitProps } from './model.js';

/**
 * What a screen reader hears: the waiting line, then the end of the wait.
 *
 * @componentKind render
 */
export const EraseConfirmWait: FC<Pick<ConfirmWaitProps, 'spoken'>> = ({ spoken }) => (
    <LiveRegion politeness="polite" visuallyHidden>
        {spoken}
    </LiveRegion>
);
