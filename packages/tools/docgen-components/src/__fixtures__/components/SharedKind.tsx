/**
 * @module fixtures/SharedKind — the kind tag and `@platform shared` as the last two tags of one block.
 */
import type { FC } from 'react';

/**
 * A shared component.
 *
 * @componentKind render
 * @platform shared
 */
export const SharedKind: FC = () => <span>shared</span>;
