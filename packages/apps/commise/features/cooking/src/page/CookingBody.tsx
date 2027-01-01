/**
 * @module page/CookingBody — the row of the page (web): the step, and what stands beside it sideways or on a desktop.
 * Below that it is a column. The media queries in `PAGE_CLASS.body` choose, because the server does not know the window.
 */
import type { FC } from 'react';

import { PAGE_CLASS } from './pageLayout.js';
import type { CookingBodyProps } from './pageProps.js';

/**
 * The reading row.
 *
 * @componentKind render
 */
export const CookingBody: FC<CookingBodyProps> = ({ children }) => <div className={PAGE_CLASS.body}>{children}</div>;
