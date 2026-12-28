/**
 * @module @commise/features-account/danger — `EraseConfirmWait` (web): why the confirm action waits, and the word that
 * the wait is over. Two regions, both mounted and empty before there is anything to say: one is seen, one is only
 * heard, so neither ever switches between the two.
 */
import { useMessages } from '@commise/i18n/react';
import { Icon } from '@commise/ui/icon';
import { LiveRegion } from '@commise/ui/live-region';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';
import type { ConfirmWaitProps } from './model.js';

/**
 * The waiting line and the spoken end of the wait.
 *
 * @componentKind render
 */
export const EraseConfirmWait: FC<ConfirmWaitProps> = ({ waits, ended, failed }) => {
    const { erase } = useMessages(accountDangerMessages);
    const end = failed ? erase.recipesError : erase.recipesReady;

    return (
        <div className={waits ? 'flex items-start gap-2 px-6 pt-2' : 'contents'}>
            {waits ? (
                <span aria-hidden="true" className="shrink-0 text-ink-muted">
                    <Icon name="info" size={16} />
                </span>
            ) : null}
            <LiveRegion politeness="polite" className="text-meta text-ink">
                {waits ? erase.confirmWaits : ''}
            </LiveRegion>
            <LiveRegion politeness="polite" visuallyHidden>
                {ended ? end : ''}
            </LiveRegion>
        </div>
    );
};
