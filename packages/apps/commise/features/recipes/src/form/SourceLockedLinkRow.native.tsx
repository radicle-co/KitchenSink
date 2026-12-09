/**
 * @module @commise/features-recipes/form — `SourceLockedLinkRow` (native): the Source row of a web page that is the recipe's
 * confirmed source (ADR-0100), the React Native leaf of `./SourceLockedLinkRow.tsx`. React Native has no declarative link,
 * so the site and the help link open through `onOpen`.
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceColumn } from './SourceColumn.native.js';
import { SourceHelpLink } from './SourceHelpLink.native.js';
import { SourceOutsideLink } from './SourceOutsideLink.native.js';

/** Props for `SourceLockedLinkRow`. */
export interface SourceLockedLinkRowNativeProps {
    readonly site: string;
    readonly url: string;
    readonly askHref?: string;
    /** Open an address in the browser. */
    readonly onOpen: (url: string) => void;
}

/**
 * The Source row of a locked web page.
 *
 * @componentKind render
 */
export const SourceLockedLinkRow: FC<SourceLockedLinkRowNativeProps> = ({ site, url, askHref, onOpen }) => {
    const { source: m } = useMessages(editorMessages);

    return (
        <SourceColumn>
            <Text typeRole="label" color="$inkMuted">
                {m.label}
            </Text>
            <SourceOutsideLink
                text={fillTemplate(m.openLinkNative, { site })}
                onPress={() => {
                    onOpen(url);
                }}
            />
            <Text typeRole="meta" color="$inkMuted" flexShrink={1}>
                {url}
            </Text>
            <Text typeRole="meta" color="$inkMuted">
                {m.locked}
            </Text>
            <SourceHelpLink href={askHref} text={m.askChangeNative} onOpen={onOpen} />
        </SourceColumn>
    );
};
