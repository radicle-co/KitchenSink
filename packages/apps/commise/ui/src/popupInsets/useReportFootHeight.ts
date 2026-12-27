/**
 * @module @commise/ui/popup-insets — reports how much of the screen's foot a task's chrome holds, and 0 when the screen goes.
 *
 * @pattern Observer — see `reportFootHeightContext`
 */
import { useContext, useEffect } from 'react';

import { ReportFootHeightContext } from './reportFootHeightContext.js';

/**
 * Keep the screen's foot reported.
 *
 * @param height - The pt from the screen's bottom edge to the top of its foot chrome, the system inset not included.
 * @sideEffect Calls the reporter the task's layout provided.
 */
export function useReportFootHeight(height: number): void {
    const report = useContext(ReportFootHeightContext);

    useEffect(() => {
        report(height);
    }, [report, height]);

    // Its own effect, so a change of height never reports a 0 between two heights.
    useEffect(
        () => () => {
            report(0);
        },
        [report],
    );
}
