import type { FC } from 'react';

import type { ResumeTimerPlace } from './resumeTimerView.js';

/**
 * A timer's name with its note.
 *
 * @componentKind render
 */
export const ResumeTimerWords: FC<{ readonly words: ResumeTimerPlace }> = ({ words }) => (
    <span className="min-w-0 flex-auto font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere]">
        {words.name}
        {words.note === undefined ? null : (
            <span className="font-body text-base font-medium text-ink-muted"> {words.note}</span>
        )}
    </span>
);
