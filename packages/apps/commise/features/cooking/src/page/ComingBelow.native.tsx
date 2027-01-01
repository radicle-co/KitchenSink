/**
 * @module page/ComingBelow (native) — the coming steps under the step, unless they stand beside it.
 *
 * @pattern Policy — `pageLayout` says where the coming steps stand
 */
import type { FC } from 'react';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageLayout } from './pageLayout.js';
import type { CookingBodyProps } from './pageProps.js';

/**
 * The place under the step.
 *
 * @componentKind orchestration
 */
export const ComingBelow: FC<CookingBodyProps> = ({ children }) =>
    pageLayout(useCookingRoom()).comingBeside ? null : <>{children}</>;
