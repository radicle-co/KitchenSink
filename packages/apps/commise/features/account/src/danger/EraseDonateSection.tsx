/**
 * @module @commise/features-account/danger — `EraseDonateSection` (web): the heading and help of the choice to keep
 * recipes public, around what the host nests.
 */
import { useMessages } from '@commise/i18n/react';
import type { FC, ReactNode } from 'react';

import { ERASE_DONATE_HEADING_ID } from './eraseChoiceIds.js';
import { accountDangerMessages } from './messages.js';

/**
 * The section.
 *
 * @componentKind render
 */
export const EraseDonateSection: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <section aria-labelledby={ERASE_DONATE_HEADING_ID} className="flex flex-col gap-2">
            <h3 id={ERASE_DONATE_HEADING_ID} className="text-label text-ink">
                {erase.donateHeading}
            </h3>
            <p className="text-meta text-ink-muted">{erase.donateHelp}</p>
            {children}
        </section>
    );
};
