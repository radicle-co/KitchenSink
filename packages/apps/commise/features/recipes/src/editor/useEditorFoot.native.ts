/**
 * @module @commise/features-recipes/editor — how much of the screen's foot the native editor holds, reported so the snackbar
 * draws above it: the pinned action bar, and the room the keyboard takes.
 *
 * The keyboard's room is the padding `KeyboardAvoider` puts under the frame, so it is the difference of two measured
 * heights. That keeps one keyboard rule: this file does not work out the keyboard's height again.
 *
 * @pattern Adapter over React Native's `onLayout` events — three layout reports become the one height the app reads
 */
import { useReportFootHeight } from '@commise/ui/popup-insets';
import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';

type LayoutHandler = (event: LayoutChangeEvent) => void;

/** The three `onLayout` handlers that feed the report. */
export interface EditorFoot {
    /** For the box the keyboard pads. */
    readonly onContainerLayout: LayoutHandler;
    /** For the frame inside it. */
    readonly onFrameLayout: LayoutHandler;
    /** For the action bar, in whichever slot it is placed. */
    readonly onBarLayout: LayoutHandler;
}

/** Nothing measured yet. */
const UNMEASURED = { container: 0, frame: 0, bar: 0 };

/**
 * Measure and report the editor's foot.
 *
 * @param barPinned - Whether the action bar stays at the foot; false while it scrolls with the form.
 * @returns The handlers to attach.
 * @sideEffect Reports the height through `useReportFootHeight`.
 */
export function useEditorFoot(barPinned: boolean): EditorFoot {
    const [heights, setHeights] = useState(UNMEASURED);

    const record =
        (part: keyof typeof UNMEASURED): LayoutHandler =>
        (event) => {
            const { height } = event.nativeEvent.layout;

            setHeights((current) => (current[part] === height ? current : { ...current, [part]: height }));
        };

    const measured = heights.container > 0 && heights.frame > 0;
    const keyboardRoom = measured ? Math.max(heights.container - heights.frame, 0) : 0;
    useReportFootHeight(keyboardRoom + (barPinned ? heights.bar : 0));

    return {
        onContainerLayout: record('container'),
        onFrameLayout: record('frame'),
        onBarLayout: record('bar'),
    };
}
