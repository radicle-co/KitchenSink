/**
 * @module ringing/DoneStepWords — the cook's words under a done timer on web: one link to the step, and the range note
 * under it (R25). A word wider than its column breaks at marked points at its full size.
 */
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import type { FC } from 'react';

import { StepWords } from '../../page/StepWords.js';
import type { DoneStepWordsProps } from './doneStepWordsProps.js';

/**
 * The words, the link to their step and the range note.
 *
 * @componentKind render
 */
export const DoneStepWords: FC<DoneStepWordsProps> = ({ lines, range, label, width, onOpen }) => {
    const linked = lines.length > 0 || label !== undefined;
    const gap = lines.length > 0 ? ' ' : '';

    return (
        <div className="text-body text-on-ringing">
            {linked && (
                <button
                    type="button"
                    role="link"
                    onClick={onOpen}
                    className={`block min-h-12 w-full text-start ${FOCUS_RING_CLASS.offset}`}
                >
                    <StepWords text={lines.join(' ')} time={undefined} typeRole="body" rowPx={width} />
                    {label === undefined ? null : (
                        <>
                            {gap}
                            <span className="whitespace-nowrap font-semibold underline underline-offset-4">
                                {label}
                            </span>
                        </>
                    )}
                </button>
            )}
            {range === undefined ? null : <p>{range}</p>}
        </div>
    );
};
