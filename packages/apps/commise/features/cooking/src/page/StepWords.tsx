/**
 * @module page/StepWords — a step's words on web: the line's time in the accent colour, and a word wider than its row
 * broken at marked points at its full size. The line is cut at the time first and hyphenated after, because the time's
 * span counts the cook's own characters.
 */
import { lineEms, lineSegments } from '@commise/ui/line-fit/web';
import type { FC } from 'react';

import type { StepWordsProps } from './pageProps.js';

/** The narrowest row of words: a 320 px page less its sides and a classic scrollbar (WCAG 1.4.10). */
const NARROWEST_ROW_PX = 320 - 2 * 16 - 20;

/** The web words, and the narrowest row they stand in where it is narrower than a page's. */
export type WebStepWordsProps = StepWordsProps & {
    /** The narrowest row the words stand in, in px. */
    readonly rowPx?: number;
};

const Piece: FC<{
    readonly text: string;
    readonly typeRole: StepWordsProps['typeRole'];
    readonly rowPx: number;
}> = ({ text, typeRole, rowPx }) =>
    // At 200% text (WCAG 1.4.4).
    lineSegments(text, lineEms(rowPx, 2, typeRole), typeRole).map((segment) =>
        segment.wide ? (
            <span key={segment.start} className="inline-block max-w-full hyphens-manual">
                {segment.text}
            </span>
        ) : (
            segment.text
        ),
    );

/**
 * The words of a line of a step.
 *
 * @componentKind render
 */
export const StepWords: FC<WebStepWordsProps> = ({ text, time, typeRole, rowPx = NARROWEST_ROW_PX }) => (
    <>
        <Piece text={time === undefined ? text : text.slice(0, time.start)} typeRole={typeRole} rowPx={rowPx} />
        {time === undefined ? null : (
            <>
                <span className="text-action-text">
                    <Piece text={text.slice(time.start, time.end)} typeRole={typeRole} rowPx={rowPx} />
                </span>
                <Piece text={text.slice(time.end)} typeRole={typeRole} rowPx={rowPx} />
            </>
        )}
    </>
);
