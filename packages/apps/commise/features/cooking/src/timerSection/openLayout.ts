/**
 * @module openLayout — how high the open timer section is, whether the step stays on the page, and where the heading
 * stands, by arithmetic on the room (spec section 17, D176, D183, D190; KTD18). No screen measures first.
 *
 * @pattern Specification — one pure rule with every number of the open section
 */
import { labelWidth, type LabelFace } from '@commise/ui/label-fit';
import { typeRole } from '@commise/ui/tokens/typography';

import type { CookingRoom } from '../room/cookingRoom.js';
import type { DoneWords } from './doneRow.js';

/** Sideways: a wide, low page (pageLayout's query). */
const SIDEWAYS_MIN_WIDTH = 640;
const SIDEWAYS_MAX_HEIGHT = 416;

const ceil4 = (px: number): number => Math.ceil(px / 4) * 4;
const button = (scale: number): number => Math.max(48, 24 * scale + 16);
const footButton = (scale: number): number => Math.max(52, 24 * scale + 16);

/** The size a role is drawn at. */
const fontPx = (role: 'timerName' | 'body' | 'cardTitle', scale: number): number => typeRole[role].size * scale;

/** How many lines the words take when they wrap at this width, word by word. */
function lineCount(text: string, face: LabelFace, size: number, width: number): number {
    const space = labelWidth(' ', face, size);
    let lines = 1;
    let used = 0;

    for (const word of text.split(' ')) {
        const own = labelWidth(word, face, size);

        if (used > 0 && used + space + own > width) {
            lines += 1;
            used = own;
        } else {
            used += used > 0 ? space + own : own;
        }
    }

    return lines;
}

/** The text column of a row in px, and the cook's text size. */
interface RowSpace {
    readonly width: number;
    readonly scale: number;
}

/**
 * The height of the name of a done row and of the line under it.
 *
 * @param name - The timer's name.
 * @param space - The name's column and the text size.
 * @returns The height in px. Pure.
 */
export function doneNameHeight(name: string, { width, scale }: RowSpace): number {
    const lines = lineCount(name, 'manropeSemibold', fontPx('timerName', scale), width);

    return (lines * 24 + 20) * scale;
}

/**
 * The lines the words of a done row take, its range note included.
 *
 * @param words - What the row quotes.
 * @param space - The words' column and the text size.
 * @returns The count. Pure.
 */
export function doneWordsLinesOf({ lines, range }: DoneWords, { width, scale }: RowSpace): number {
    return [lines.join(' '), range ?? '']
        .filter((text) => text !== '')
        .reduce((sum, text) => sum + lineCount(text, 'interRegular', fontPx('body', scale), width), 0);
}

/** The words and labels of the Finish question. */
export interface FootQuestion {
    readonly words: string;
    readonly stop: string;
    readonly keep: string;
    readonly back: string;
}

/** What stands at the foot: Back and Next step, or the question in the buttons' area. */
export type FootInput =
    | { readonly scale: number; readonly question?: undefined }
    | {
          readonly scale: number;
          /** The buttons' area, in px. */
          readonly width: number;
          readonly pageWidth: number;
          readonly question: FootQuestion;
      };

/**
 * The height of what stands under the open section (D190). The buttons of the question stand in one row; when they do
 * not fit, Back loses its arrow; when they still do not, Back takes a row of its own.
 *
 * @param input - The text size, and the question with its room.
 * @returns The height in px. Pure.
 */
export function footHeightOf(input: FootInput): number {
    const { scale } = input;

    if (input.question === undefined) {
        return footButton(scale);
    }

    const { width, pageWidth, question } = input;
    // The side paddings of D190 without Back's arrow, which goes before a second row does.
    const paddings = pageWidth <= 240 * scale ? 3 * 28 : 36 + 40 + 36;
    const labels = [question.back, question.stop, question.keep].reduce(
        (sum, text) => sum + labelWidth(text, 'interSemibold', fontPx('cardTitle', scale)),
        0,
    );
    const oneRow = labels + paddings + 2 * 8 <= width;
    const buttons = oneRow ? footButton(scale) : 2 * footButton(scale) + 8;

    return lineCount(question.words, 'interSemibold', fontPx('cardTitle', scale), width) * 24 * scale + 8 + buttons;
}

/** What the open section is made from. */
export interface OpenLayoutInput {
    readonly room: CookingRoom;
    readonly rows: number;
    /** {@link doneWordsLinesOf} of the first done row; 0 when no row is done. */
    readonly doneWordsLines: number;
    /** {@link doneNameHeight} of the first done row; 0 when no row is done. */
    readonly nameHeight: number;
    /** {@link footHeightOf}. */
    readonly footHeight: number;
}

/** The open section: the whole dock's height, and what is left of the page. */
export interface OpenLayout {
    readonly height: number;
    readonly step: 'shown' | 'hidden';
    readonly heading: 'ownRow' | 'withActions';
}

/** From the top of the first done row to the first line of the cook's words. */
function wordsTop({ width, scale }: CookingRoom, nameHeight: number, narrowSideways: boolean): number {
    if (narrowSideways) {
        return 8 + Math.max(nameHeight, button(scale)) + 4;
    }

    // shortcut: spec 17 gives this height at 200% only; measure it again if 320 px at 300% must be exact.
    if (width <= 176 * scale) {
        return 160;
    }

    return width <= 240 * scale
        ? 12 + nameHeight + 4 + button(scale) + 4 + 8
        : 12 + Math.max(nameHeight, button(scale)) + 8;
}

/**
 * The open section grows until two whole lines of the first done row's words show, and the step gives way for it, down
 * to one line. When the first row (sideways: also one line of its words) does not fit beside that line, the step leaves.
 *
 * @param input - The room, the rows and the foot.
 * @returns The dock height, the step and the heading. Pure.
 */
export function openLayout({ room, rows, doneWordsLines, nameHeight, footHeight }: OpenLayoutInput): OpenLayout {
    const { width, height, scale } = room;
    const sideways = width >= SIDEWAYS_MIN_WIDTH && height <= SIDEWAYS_MAX_HEIGHT;
    const narrowSideways = sideways && width < 832 * scale;
    const narrow = width <= 240 * scale;
    const topRow = button(scale) + (narrow ? 8 : sideways && width >= 640 * scale ? 12 : 16);
    const atMost = height - (topRow + ceil4(Math.max(16, 18 * scale)) + 36 * scale + 4);
    const heading = narrow ? 48 : button(scale);
    const gap = ceil4(Math.max(16, (narrow ? 12 : 18) * scale));
    // Sideways, the heading and, from 832 px of normal text, the foot stand beside the section.
    const chrome = narrowSideways ? 36 + footHeight : sideways ? 68 : 12 + heading + gap + footHeight + 16;
    const top = wordsTop(room, nameHeight, narrowSideways);
    const line = 24 * scale;
    const where = narrowSideways ? 'withActions' : 'ownRow';

    if (chrome + top + (narrowSideways && doneWordsLines > 0 ? line : 0) > atMost) {
        return { height: height - topRow - 8, step: 'hidden', heading: where };
    }

    const cap = narrowSideways
        ? atMost
        : sideways
          ? height - 164
          : narrow
            ? Math.max(380, height - 80 - ceil4(18 * scale) - 108 * scale)
            : height - 212;
    const twoLines = chrome + top + Math.min(2, doneWordsLines) * line + Math.max(28, 20 * scale);
    const rowEnd = chrome + top + doneWordsLines * line + 12;
    const wanted = doneWordsLines === 0 ? 0 : rows === 1 && rowEnd - twoLines <= 13 ? rowEnd : twoLines;

    return { height: Math.min(atMost, Math.max(cap, wanted)), step: 'shown', heading: where };
}
