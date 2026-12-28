'use client';

/**
 * @module CookingLineRow — one line of a cooking step, as the web checkbox the cook ticks.
 *
 * The whole row is the control: a `button` with `role="checkbox"`, named by the line's text, at least 44 px tall, as
 * the recipe page's ingredient row is. Each line is set in its `LINE_TYPE` entry. A ticked line dims to `inkMuted`,
 * never struck through.
 */
import { CheckBoxGlyph } from '@commise/ui/check-box-glyph';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { stepDownStyle } from '@commise/ui/line-fit/web';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { CSSProperties, FC } from 'react';

import { CookingLineText } from './CookingLineText.js';
import type { CookingLineRowProps } from './cookingViewProps.js';
import { LINE_TYPE } from './focusLineType.js';

/** The id of the focus line's row, so focus can be sent to it when the row it was on goes away. */
export const COOKING_FOCUS_LINE_ID = 'cooking-focus-line';

/** The row's `px-2`, both sides, which the text is narrower than the wrapper by. */
const ROW_PADDING_REM = 1;

/**
 * The web cooking line row. The wrapper is the size container, set in the line's unstepped role, so the hanging indent
 * is kept only when the column beside the box holds 8 em. Below that the box floats at the start of the first line and
 * later lines run under it.
 *
 * @componentKind render
 */
export const CookingLineRow: FC<CookingLineRowProps> = ({ line, emphasis }) => {
    const stepped = emphasis === 'focus' ? stepDownStyle(line.text, ROW_PADDING_REM) : undefined;
    // The floated box is at most one DRAWN line tall, or a stepped-down line's second line is indented too.
    const boxLimit: CSSProperties & Record<'--cooking-line', string | undefined> = {
        '--cooking-line': stepped?.lineHeight,
    };

    return (
        <div className={`[container-type:inline-size] ${LINE_TYPE[emphasis].webClassName}`}>
            <button
                type="button"
                id={emphasis === 'focus' ? COOKING_FOCUS_LINE_ID : undefined}
                role="checkbox"
                aria-checked={line.checked}
                aria-label={line.text}
                style={boxLimit}
                onClick={line.onToggle}
                className={`block min-h-11 w-full items-start rounded-md px-2 py-2 text-start [&>:first-child]:float-start [&>:first-child]:me-3 [&>:first-child]:max-h-(--cooking-line) ${LINE_TYPE[emphasis].webHangingClassName} ${PRESS_FILL_CLASS.pointer} ${FOCUS_RING_CLASS.inset}`}
            >
                <CheckBoxGlyph checked={line.checked} textRole={LINE_TYPE[emphasis].nativeTypeRole} />
                <span
                    className={`block min-w-0 flex-1 font-body ${LINE_TYPE[emphasis].webClassName} ${line.checked ? 'text-ink-muted' : 'text-ink'}`}
                    style={stepped}
                >
                    <CookingLineText text={line.text} />
                </span>
            </button>
        </div>
    );
};
