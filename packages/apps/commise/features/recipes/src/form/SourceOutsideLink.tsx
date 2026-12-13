/**
 * @module @commise/features-recipes/form — `SourceOutsideLink` (web): a link to another page, opened in a new tab without
 * handing it this page. The native leaf is `./SourceOutsideLink.native.tsx`.
 *
 * @pattern Adapter over the platform link — the house words and look on a plain anchor
 */
import type { FC } from 'react';

import type { SourceOutsideLinkProps } from './sourceRowProps.js';

/**
 * A link that opens in a new tab.
 *
 * @componentKind render
 */
export const SourceOutsideLink: FC<SourceOutsideLinkProps> = ({ text, href }) => (
    <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="min-h-11 min-w-0 self-start py-2 text-body-sm font-medium text-action-text underline underline-offset-2"
    >
        {text}
    </a>
);
