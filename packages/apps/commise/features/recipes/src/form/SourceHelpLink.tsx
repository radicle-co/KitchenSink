/**
 * @module @commise/features-recipes/form — `SourceHelpLink` (web): the help link of a locked row and of "I wrote this".
 * The native leaf is `./SourceHelpLink.native.tsx`.
 */
import type { FC } from 'react';
import type { SourceHelpLinkProps } from './sourceRowProps.js';

/**
 * A text link to ask us, opening in a new tab: left-aligned, never a button.
 *
 * @componentKind render
 */
export const SourceHelpLink: FC<SourceHelpLinkProps> = ({ href, text }) =>
    href === undefined ? null : (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-11 min-w-0 self-start py-2 text-body-sm font-medium text-action-text underline underline-offset-2"
        >
            {text}
        </a>
    );
