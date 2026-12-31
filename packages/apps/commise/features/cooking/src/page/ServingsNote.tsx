/**
 * @module page/ServingsNote — the note under a step when the cook scaled the recipe (web).
 */
import type { FC } from 'react';

import type { ServingsNoteProps } from './pageProps.js';

/**
 * The servings note.
 *
 * @componentKind render
 */
export const ServingsNote: FC<ServingsNoteProps> = ({ note }) => (
    <p role="note" className="text-meta text-ink-soft">
        {note}
    </p>
);
