/**
 * @module @commise/ui/label-fit — which of a label's forms fits its room, worked out from the font's own widths, so no
 * screen measures after layout (`specs/008-cooking-mode/plan.md` section 11).
 *
 * @pattern Specification — one pure rule: the first candidate that fits
 */
import { wordWidthEm, type LabelFace } from './wordWidth.js';

export type { LabelFace };

/** A label's forms from the longest to the shortest, already in the reader's language. */
export type Labels = readonly [string, ...string[]];

/**
 * How wide one line of text is, in px. Pure.
 *
 * @param text - The words, on one line.
 * @param face - The face they are drawn in.
 * @param fontPx - The size they are drawn at, after text scaling.
 */
export function labelWidth(text: string, face: LabelFace, fontPx: number): number {
    return wordWidthEm(text, face) * fontPx;
}

/**
 * The first label that fits the room, or the last one when none does. Pure.
 *
 * @param labels - The candidates, longest first.
 * @param face - The face the label is drawn in.
 * @param fontPx - The size it is drawn at, after text scaling.
 * @param room - The width it has, in px.
 */
export function firstThatFits(labels: Labels, face: LabelFace, fontPx: number, room: number): string {
    return labels.find((label) => labelWidth(label, face, fontPx) <= room) ?? labels.at(-1) ?? labels[0];
}
