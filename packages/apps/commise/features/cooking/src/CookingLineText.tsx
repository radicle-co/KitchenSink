/**
 * @module CookingLineText — the words of a cooking line on web. A word that could be wider than its row is set apart
 * with soft hyphens: it moves to the next line whole, and breaks only when it is wider than the line (CL-651).
 */
import { lineSegments } from '@commise/ui/line-fit/web';
import type { FC } from 'react';

import { WIDE_WORD_EM } from './cookingLayout.js';

/**
 * The words of a line.
 *
 * @componentKind render
 */
export const CookingLineText: FC<{ readonly text: string }> = ({ text }) =>
    lineSegments(text, WIDE_WORD_EM).map((segment) =>
        segment.wide ? (
            <span key={segment.start} className="inline-block max-w-full hyphens-manual">
                {segment.text}
            </span>
        ) : (
            segment.text
        ),
    );
