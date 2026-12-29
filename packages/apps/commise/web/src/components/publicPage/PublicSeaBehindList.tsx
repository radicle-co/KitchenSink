/**
 * @module publicPage/PublicSeaBehindList — the still sea behind the first card of a list.
 * `globals.css` sets where it stands.
 */
import type { FC } from 'react';

import { Waves } from './Waves';

/**
 * The sea behind the first card of a list.
 *
 * @returns The sea, with nothing for a screen reader.
 * @componentKind render
 */
export const PublicSeaBehindList: FC = () => (
    <div aria-hidden="true" data-public-sea="list">
        <Waves />
    </div>
);
