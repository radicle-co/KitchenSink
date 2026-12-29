'use client';

/**
 * @module publicPage/useSharesOneRow — whether two parts of a wrapping row stand side by side.
 *
 * It reads the laid-out boxes, so large text, page zoom, a narrow window and long words are one rule, and no text size
 * is looked at. Two rows touch exactly, so the second part's top is compared with the MIDDLE of the first, which
 * rounding cannot cross.
 *
 * @pattern Observer — a `ResizeObserver` on the row and both parts
 */
import { useEffect, useState, type RefObject } from 'react';

/**
 * @param rowRef - The wrapping row.
 * @param firstRef - Its first part.
 * @param secondRef - Its second part.
 * @returns Whether the second part starts beside the first. `true` on the server and in the first drawing.
 * @sideEffect Observes the three elements while mounted.
 */
export function useSharesOneRow(
    rowRef: RefObject<HTMLElement | null>,
    firstRef: RefObject<HTMLElement | null>,
    secondRef: RefObject<HTMLElement | null>,
): boolean {
    const [oneRow, setOneRow] = useState(true);

    useEffect(() => {
        const row = rowRef.current;
        const first = firstRef.current;
        const second = secondRef.current;

        if (row === null || first === null || second === null || typeof ResizeObserver === 'undefined') {
            return undefined;
        }

        const observer = new ResizeObserver(() => {
            const box = first.getBoundingClientRect();

            setOneRow(second.getBoundingClientRect().top < box.top + box.height / 2);
        });

        [row, first, second].forEach((element) => {
            observer.observe(element);
        });

        return () => {
            observer.disconnect();
        };
    }, [rowRef, firstRef, secondRef]);

    return oneRow;
}
