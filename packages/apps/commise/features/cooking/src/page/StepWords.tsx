/**
 * @module page/StepWords — a step's words on web: the line's time in the accent colour, and a word wider than its row
 * broken at marked points at its full size. The line is cut at the time first and hyphenated after, because the time's
 * span counts the cook's own characters.
 */
import { typeRole } from '@commise/ui/tokens/typography';
import { lineSegments } from '@commise/ui/line-fit/web';
import { lineFaceOf } from '@commise/ui/line-fit';
import type { FC } from 'react';

import type { StepWordsProps } from './pageProps.js';

/** The narrowest row: a 320 px page less its sides and a classic scrollbar, at 200% text (WCAG 1.4.4, 1.4.10). */
const NARROWEST_ROW_PX = 320 - 2 * 16 - 20;

const Piece: FC<{ readonly text: string; readonly typeRole: StepWordsProps['typeRole'] }> = ({
    text,
    typeRole: role,
}) =>
    lineSegments(text, NARROWEST_ROW_PX / (typeRole[role].size * 2), lineFaceOf(role)).map((segment) =>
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
export const StepWords: FC<StepWordsProps> = ({ text, time, typeRole: role }) => (
    <>
        <Piece text={time === undefined ? text : text.slice(0, time.start)} typeRole={role} />
        {time === undefined ? null : (
            <>
                <span className="text-action-text">
                    <Piece text={text.slice(time.start, time.end)} typeRole={role} />
                </span>
                <Piece text={text.slice(time.end)} typeRole={role} />
            </>
        )}
    </>
);
