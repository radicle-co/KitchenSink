/**
 * @module @commise/ui/sheet — when a sheet's window has left the screen, for React Native (`docs/design/rowEditorBlueprint.md`
 * decision 5).
 *
 * iOS presents one window at a time, so a host that opens another waits for this one to go. React Native reports `onDismiss`
 * on iOS only, and only for a Modal still mounted with `visible={false}` (React Native 0.86 `Modal.js`). Elsewhere the window
 * leaves in the closing commit, so the close itself is the report.
 */
import { useEffect, useEffectEvent, useState } from 'react';
import { Platform } from 'react-native';

import { SHEET_EXIT_FALLBACK_MS } from './sheetEngineLifecycle.js';
import { useOpenEdges } from './useOpenEdges.js';

/** What {@link useWindowDismissal} follows. */
export interface WindowDismissalInput {
    /** Whether the window is up. */
    readonly visible: boolean;
    /** Whether the window is down for a while with its sheet still open: that is not a close. */
    readonly held?: boolean;
    /** Called once for each close, when the window is off the screen. */
    readonly onDismissed: (() => void) | undefined;
}

/**
 * Report each close of a sheet's window once, when the window is off the screen.
 *
 * @param input - Whether the window is up or held, and the callback to report to.
 * @returns The `onDismiss` handler for the window: `undefined` where React Native reports no dismissal.
 * @sideEffect Calls `onDismissed`, and on iOS arms a timer that stands in for a report React Native loses.
 */
export function useWindowDismissal({
    visible,
    held = false,
    onDismissed,
}: WindowDismissalInput): (() => void) | undefined {
    const { opens, closes } = useOpenEdges(visible || held);
    // iOS: the close whose `onDismiss` has arrived. A repeated report of one close sets the same value, so it is not a
    // second dismissal.
    const [dismissedClose, setDismissedClose] = useState(0);
    // iOS: the showing that a dismissal report reached while it was up. React Native's `Modal.js` sets `isRendered`
    // false on every report and back to true only when `visible` turns true, so that showing's close unmounts the Modal
    // at once and is never reported. The render that sees the close reports it, as on Android.
    const [strandedOpening, setStrandedOpening] = useState<number | undefined>(undefined);
    const reportsDismissal = Platform.OS === 'ios';

    if (reportsDismissal && !visible && strandedOpening === opens && dismissedClose !== closes) {
        setDismissedClose(closes);
    }

    const dismissed = reportsDismissal ? dismissedClose : closes;
    const awaitsReport = !visible && !held && dismissed !== closes;
    // The host's latest callback, read when the dismissal is reported; a new callback re-reports nothing.
    const reportDismissed = useEffectEvent(() => onDismissed?.());

    useEffect(() => {
        if (dismissed > 0) {
            reportDismissed();
        }
    }, [dismissed]);

    // @sideEffect A lost report must not strand the host, so the longest exit stands in for it.
    useEffect(() => {
        if (!awaitsReport) {
            return undefined;
        }

        const timer = setTimeout(() => {
            setDismissedClose(closes);
        }, SHEET_EXIT_FALLBACK_MS);

        return () => {
            clearTimeout(timer);
        };
    }, [awaitsReport, closes]);

    if (!reportsDismissal) {
        return undefined;
    }

    return () => {
        // A dismissal that lands while the window is up belongs to an earlier close, and strands this showing.
        if (visible) {
            setStrandedOpening(opens);
        } else {
            setDismissedClose(closes);
        }
    };
}
