/**
 * @module ringing/DoneStepWords — the cook's words under a done timer on web: one link to the step, and the range note
 * under it (R25). A word wider than its row breaks at marked points at its full size.
 */
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { lineEms, lineSegments } from '@commise/ui/line-fit/web';
import type { FC } from 'react';

import type { DoneStepWordsProps } from './doneStepWordsProps.js';

/** The narrowest row of words: a 320 px page less its sides and a classic scrollbar (WCAG 1.4.10). */
const NARROWEST_ROW_PX = 320 - 2 * 16 - 20;

/**
 * The words, the link to their step and the range note.
 *
 * @componentKind render
 */
export const DoneStepWords: FC<DoneStepWordsProps> = ({ lines, range, label, onOpen }) => (
    <div className="text-body text-on-ringing">
        {lines.length === 0 && label === undefined ? null : (
            <button
                type="button"
                role="link"
                onClick={onOpen}
                className={`block min-h-12 w-full text-start ${FOCUS_RING_CLASS.offset}`}
            >
                {/* At 200% text (WCAG 1.4.4). */}
                {lineSegments(lines.join(' '), lineEms(NARROWEST_ROW_PX, 2, 'body'), 'body').map((segment) =>
                    segment.wide ? (
                        <span key={segment.start} className="inline-block max-w-full hyphens-manual">
                            {segment.text}
                        </span>
                    ) : (
                        segment.text
                    ),
                )}
                {label === undefined ? null : (
                    <>
                        {lines.length === 0 ? null : ' '}
                        <span className="whitespace-nowrap font-semibold underline underline-offset-4">{label}</span>
                    </>
                )}
            </button>
        )}
        {range === undefined ? null : <p>{range}</p>}
    </div>
);
