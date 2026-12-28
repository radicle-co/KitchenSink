'use client';

/**
 * @module CookingLineText — the words of a cooking line on web. A word that could be wider than its row is set apart
 * with soft hyphens: it moves to the next line whole, and breaks only when it is wider than the line (CL-651).
 */
import { lineSegments } from '@commise/ui/line-fit/web';
import type { FC } from 'react';

/**
 * The words of a line.
 *
 * @componentKind render
 */
export const CookingLineText: FC<{ readonly text: string }> = ({ text }) =>
    lineSegments(text).map((segment, index) =>
        segment.wide ? (
            // The segments of one line, in order; their place is their identity.
            <span key={index} className="inline-block max-w-full hyphens-manual">
                {segment.text}
            </span>
        ) : (
            segment.text
        ),
    );
