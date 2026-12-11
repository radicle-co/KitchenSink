/**
 * @module timerDockRows — chooses the row component for each dock row. The screen composes the dock from what this
 * returns, so no row takes a mode and no component switches on a state (the no-behaviour-props law, decisions/0138).
 *
 * The rows come from `@commise/ui/cooking-timer-row`, which the bundler resolves to the web or the native leaf, so one
 * factory serves both platforms.
 *
 * @pattern Visitor — an exhaustive switch over the row's discriminated union
 */
import { CookingTimerSummary, DoneTimerRow, PausedTimerRow, RunningTimerRow } from '@commise/ui/cooking-timer-row';
import type { ReactElement } from 'react';

import type { TimerDockRow } from './useCookingTimerDock.js';

/**
 * One element per dock row, keyed by the timer's id.
 *
 * @param rows - The dock's rows.
 * @returns The Running, Paused or Done row for each, with its summary nested as children. Pure.
 */
export function timerDockRows(rows: readonly TimerDockRow[]): readonly ReactElement[] {
    return rows.map((row) => {
        const summary = <CookingTimerSummary {...row.summary} />;

        switch (row.kind) {
            case 'running':
                return (
                    <RunningTimerRow key={row.id} pause={row.pause} cancel={row.cancel}>
                        {summary}
                    </RunningTimerRow>
                );
            case 'paused':
                return (
                    <PausedTimerRow key={row.id} resume={row.resume} cancel={row.cancel}>
                        {summary}
                    </PausedTimerRow>
                );
            case 'done':
                return (
                    <DoneTimerRow key={row.id} stop={row.stop}>
                        {summary}
                    </DoneTimerRow>
                );
        }
    });
}
