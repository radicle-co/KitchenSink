/**
 * @module page/ComingBelow — the coming steps under the step (web): CSS hides them where they stand beside it.
 */
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { CookingBodyProps } from './pageProps.js';

/**
 * The place under the step.
 *
 * @componentKind orchestration
 */
export const ComingBelow: FC<CookingBodyProps> = ({ children }) => <div className={PAGE_CLASS.below}>{children}</div>;
