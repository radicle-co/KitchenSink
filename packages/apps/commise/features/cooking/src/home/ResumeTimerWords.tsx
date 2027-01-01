import type { FC } from 'react';

import { NAME } from './resumeCardClasses.js';
import type { ResumeTimerPlace } from './resumeTimerView.js';

/**
 * A timer's name with its note.
 *
 * @componentKind render
 */
export const ResumeTimerWords: FC<{ readonly words: ResumeTimerPlace }> = ({ words }) => (
    <span className={`min-w-0 flex-auto ${NAME}`}>
        {words.name}
        {words.note === undefined ? null : (
            <span className="font-body text-base font-medium text-ink-muted"> {words.note}</span>
        )}
    </span>
);
