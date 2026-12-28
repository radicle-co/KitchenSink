/**
 * @module publicPage/PublicSeaAtFoot — the still sea that ends a page with no list, below the words.
 * `globals.css` sets where it stands.
 */
import type { FC } from 'react';

import { Waves } from './Waves';

/**
 * @returns The sea, with nothing for a screen reader.
 * @componentKind render
 */
export const PublicSeaAtFoot: FC = () => (
    <div aria-hidden="true" data-public-sea="foot">
        <Waves />
    </div>
);
