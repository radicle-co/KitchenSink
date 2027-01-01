/**
 * @module CookingLineText — the words of a cooking line on web. A word that could be wider than its row is set apart
 * with its break points: it moves to the next line whole, and breaks only when it is wider than the line (CL-651).
 */
import { lineEms, lineSegments } from '@commise/ui/line-fit/web';
import type { FC } from 'react';

import { WEB_LINE_GUTTER } from './cookingLayout.js';

/** The narrowest web page: 320 CSS px (WCAG 1.4.10) less an allowance for a classic scrollbar. */
const NARROWEST_PAGE_PX = 320 - 20;

/** The web text scale the width is worked out at (WCAG 1.4.4). */
const TEXT_SCALE = 2;

/** Both sides, on the step and on the row. */
const LINE_PADDING_PX = 2 * 2 * WEB_LINE_GUTTER.px * TEXT_SCALE;

/** The widest word, in em, that the narrowest row always holds. A word no wider never has to break. */
const WIDE_WORD_EM = lineEms(NARROWEST_PAGE_PX - LINE_PADDING_PX, TEXT_SCALE, 'readingBody');

/**
 * The words of a line.
 *
 * @componentKind render
 */
export const CookingLineText: FC<{ readonly text: string }> = ({ text }) =>
    lineSegments(text, WIDE_WORD_EM, 'readingBody').map((segment) =>
        segment.wide ? (
            <span key={segment.start} className="inline-block max-w-full hyphens-manual">
                {segment.text}
            </span>
        ) : (
            segment.text
        ),
    );
