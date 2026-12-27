/**
 * @module @commise/ui/popup-insets — how a task screen tells its mount how much of the screen's foot its own chrome holds, so
 * the app's one snackbar host draws above it. The screen knows no navigator: the task's layout provides this callback and
 * adds the route's key before it reports on (`ReportPageFootContext`).
 *
 * @pattern Observer — the screen reports each change; the task's layout subscribes by providing the callback
 */
import { createContext } from 'react';

/** Called with the pt from the screen's bottom edge to the top of its foot chrome, or 0 when it holds none. */
export type ReportFootHeight = (height: number) => void;

/** Without a task layout (a test of one screen) a report goes nowhere. */
export const ReportFootHeightContext = createContext<ReportFootHeight>(() => undefined);
