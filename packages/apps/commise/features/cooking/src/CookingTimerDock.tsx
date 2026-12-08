'use client';

/**
 * @module CookingTimerDock — the web timer dock: one row for each timer of this recipe, pinned in the foot above the
 * Next preview and the actions.
 *
 * Presentational: props → JSX. The rows share the foot's 16 px gutter with the preview and Back / Next.
 *
 * @pattern Composite — each row is the shared frame with the shared summary nested inside
 */
import { CookingTimerRow, CookingTimerSummary } from '@commise/ui/cooking-timer-row';
import type { FC } from 'react';

import type { TimerDockRow } from './timer/useCookingTimerDock.js';

/** Props for {@link CookingTimerDock}. */
export interface CookingTimerDockProps {
    readonly rows: readonly TimerDockRow[];
}

/** The web timer dock. */
export const CookingTimerDock: FC<CookingTimerDockProps> = ({ rows }) => (
    <div className="flex flex-col gap-2 px-4">
        {rows.map((row) => (
            <CookingTimerRow key={row.id} state={row.state}>
                <CookingTimerSummary {...row.summary} />
            </CookingTimerRow>
        ))}
    </div>
);
