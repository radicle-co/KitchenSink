/**
 * @module @commise/features-account/danger — `EraseRecipesWait` (web): the recipe list is still being read. The status
 * says it once; the count and the bar are outside it, or a long read would be spoken page by page.
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { LiveRegion } from '@commise/ui/live-region';
import { ProgressBar } from '@commise/ui/progress-bar';
import type { FC } from 'react';

import { accountDangerMessages } from './messages.js';
import type { RecipesWaitProps } from './model.js';

/**
 * The wait, with how far it is once the first page says how many there are.
 *
 * @componentKind render
 */
export const EraseRecipesWait: FC<RecipesWaitProps> = ({ loaded, total }) => {
    const { erase } = useMessages(accountDangerMessages);

    return (
        <div className="flex flex-col gap-1">
            <LiveRegion politeness="polite" announceOnMount className="text-meta text-ink-muted">
                {erase.recipesLoadingLabel}
            </LiveRegion>
            {total === undefined ? null : (
                <>
                    <p className="text-meta text-ink-muted">
                        {fillTemplate(erase.recipesLoadedCount, { loaded, total })}
                    </p>
                    <ProgressBar label={erase.recipesLoadingLabel} value={loaded} max={total} />
                </>
            )}
        </div>
    );
};
