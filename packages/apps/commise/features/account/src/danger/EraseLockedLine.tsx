/**
 * @module @commise/features-account/danger — `EraseLockedLine` (web): why the choice of recipes is locked.
 */
import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

import { ERASE_LOCKED_LINE_ID } from './eraseChoiceIds.js';

/**
 * A lock and the sentence. It is plain text: the dialog speaks it from its own region.
 *
 * @componentKind render
 */
export const EraseLockedLine: FC<{ readonly line: string }> = ({ line }) => (
    <div className="flex items-start gap-3 px-0.5">
        <span className="shrink-0 text-action-text">
            <Icon name="lock" size={20} />
        </span>
        <p id={ERASE_LOCKED_LINE_ID} className="text-caption text-ink">
            {line}
        </p>
    </div>
);
