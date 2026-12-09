/**
 * @module @commise/features-recipes/form — `SourceHelpLink` (native): the help link of a locked row and of "I wrote this".
 * The web leaf is `./SourceHelpLink.tsx`.
 */
import type { FC } from 'react';

import { SourceOutsideLink } from './SourceOutsideLink.native.js';

/** Props for `SourceHelpLink`. */
export interface SourceHelpLinkNativeProps {
    /** The support page for this recipe, or `undefined` when no address is configured: then nothing is drawn. */
    readonly href?: string;
    readonly text: string;
    /** Open the address in the browser. */
    readonly onOpen: (url: string) => void;
}

/**
 * A link to ask us, opening in the browser.
 *
 * @componentKind render
 */
export const SourceHelpLink: FC<SourceHelpLinkNativeProps> = ({ href, text, onOpen }) =>
    href === undefined ? null : (
        <SourceOutsideLink
            text={text}
            onPress={() => {
                onOpen(href);
            }}
        />
    );
