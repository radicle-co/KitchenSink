/**
 * @module page/drawnSpan — where a span of the cook's line lands in the words as drawn, which may hold break points the
 * fit inserted.
 */
import type { ReadingSpan } from '@kitchensink/cooking-core';

/**
 * The span in the drawn words.
 *
 * @param text - The cook's line.
 * @param drawn - The same line with characters inserted, and none taken out.
 * @param span - A span of `text`.
 * @returns The span of `drawn` that holds the same characters. Pure.
 */
export function drawnSpan(text: string, drawn: string, { start, end }: ReadingSpan): ReadingSpan {
    const places: number[] = [];

    for (let at = 0; places.length < end && at < drawn.length; at += 1) {
        if (drawn[at] === text[places.length]) {
            places.push(at);
        }
    }

    return { start: places[start] ?? drawn.length, end: (places[end - 1] ?? drawn.length - 1) + 1 };
}
