'use client';

/**
 * Focus across a change of frame (003A-DATASOURCES2). The leaving frame notes, before React takes its elements away,
 * whether focus was inside it; after the new frame is in the document, focus that was lost goes to its title. Focus that
 * was nowhere, or that the reader has moved, stays.
 *
 * @pattern Memento — the leaving frame records the one fact that its removal would destroy
 */
import { useLayoutEffect, useRef, type FC, type ReactNode, type RefObject } from 'react';

/** Props for {@link FocusSurvivesFrame}. */
export interface FocusSurvivesFrameProps {
    /** Set when this frame goes away with focus inside it. */
    readonly lostFocusRef: RefObject<boolean>;
    readonly children: ReactNode;
}

/**
 * One frame, which records as it leaves whether focus was inside it. A new `key` is a new frame.
 *
 * @param props - Where the fact is recorded, and the frame.
 * @returns The frame.
 * @componentKind render
 */
export const FocusSurvivesFrame: FC<FocusSurvivesFrameProps> = ({ lostFocusRef, children }) => {
    // A ref: whether focus is inside is a question for the document, asked at the moment of removal.
    const frameRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const frame = frameRef.current;

        return () => {
            lostFocusRef.current = frame?.contains(document.activeElement) === true;
        };
    }, [lostFocusRef]);

    return (
        <div ref={frameRef} className="contents">
            {children}
        </div>
    );
};

/**
 * @param frame - Which frame is drawn: a change of this value is a change of frame.
 * @returns The ref of the element around every frame, and the ref each frame records into.
 * @sideEffect Moves focus to the new frame's `h1` when the leaving frame held it.
 */
export function useFocusOnFrameChange(frame: boolean): {
    readonly rootRef: RefObject<HTMLDivElement | null>;
    readonly lostFocusRef: RefObject<boolean>;
} {
    // Refs, for focus only: nothing drawn depends on them.
    const rootRef = useRef<HTMLDivElement>(null);
    const lostFocusRef = useRef(false);

    useLayoutEffect(() => {
        if (lostFocusRef.current) {
            lostFocusRef.current = false;
            rootRef.current?.querySelector<HTMLElement>('h1')?.focus();
        }
    }, [frame]);

    return { rootRef, lostFocusRef };
}
