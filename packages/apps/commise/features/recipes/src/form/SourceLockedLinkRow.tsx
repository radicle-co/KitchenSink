/**
 * @module @commise/features-recipes/form — `SourceLockedLinkRow` (web): the Source row of a web page that is the recipe's
 * confirmed source (ADR-0023 section 1b, ADR-0100): the site as a link that opens in a new tab, the address, the reason and a
 * link to ask us. No field. The native leaf is `./SourceLockedLinkRow.native.tsx`.
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import type { FC } from 'react';

import { editorMessages } from '../editor/messages.js';
import { SourceHelpLink } from './SourceHelpLink.js';

/** Props for `SourceLockedLinkRow`. */
export interface SourceLockedLinkRowProps {
    readonly site: string;
    readonly url: string;
    readonly askHref?: string;
}

/**
 * The Source row of a locked web page.
 *
 * @componentKind render
 */
export const SourceLockedLinkRow: FC<SourceLockedLinkRowProps> = ({ site, url, askHref }) => {
    const { source: m } = useMessages(editorMessages);

    return (
        <div className="flex flex-col gap-1">
            <span className="text-label text-ink-muted">{m.label}</span>
            <a
                href={url}
                target="_blank"
                // The address is the cook's own and was proved a web link, but it is still another site's page.
                rel="noopener noreferrer nofollow ugc"
                className="min-w-0 break-all text-body-sm font-medium text-action-text underline underline-offset-2"
            >
                {fillTemplate(m.openLinkWeb, { site })}
            </a>
            <span className="min-w-0 break-all text-caption text-ink-muted">{url}</span>
            <p className="text-caption text-ink-muted">{m.locked}</p>
            <SourceHelpLink href={askHref} text={m.askChangeWeb} />
        </div>
    );
};
