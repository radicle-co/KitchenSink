/**
 * @module @commise/features-recipes/form — `SourceHelpLink` (native): the help link of a locked row and of "I wrote this".
 * The web leaf is `./SourceHelpLink.tsx`.
 */
import type { FC } from 'react';

import { SourceOutsideLink } from './SourceOutsideLink.native.js';
import type { SourceHelpLinkProps, SourceNativeProps } from './sourceRowProps.js';

/**
 * A link to ask us, opening in the browser.
 *
 * @componentKind render
 */
export const SourceHelpLink: FC<SourceNativeProps<SourceHelpLinkProps>> = ({ href, text, onOpen }) =>
    href === undefined ? null : (
        <SourceOutsideLink
            text={text}
            onPress={() => {
                onOpen(href);
            }}
        />
    );
