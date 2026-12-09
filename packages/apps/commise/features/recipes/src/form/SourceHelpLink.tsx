/**
 * @module @commise/features-recipes/form — `SourceHelpLink` (web): the help link of a locked row and of "I wrote this".
 * The native leaf is `./SourceHelpLink.native.tsx`.
 */
import type { FC } from 'react';

import { SourceOutsideLink } from './SourceOutsideLink.js';
import type { SourceHelpLinkProps } from './sourceRowProps.js';

/**
 * A text link to ask us, opening in a new tab: left-aligned, never a button.
 *
 * @componentKind render
 */
export const SourceHelpLink: FC<SourceHelpLinkProps> = ({ href, text }) =>
    href === undefined ? null : <SourceOutsideLink href={href} text={text} />;
