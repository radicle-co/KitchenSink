/**
 * @module openLayout — how high the open timer section is, whether the step stays on the page, and where the heading
 * stands, by arithmetic on the room (spec section 17, D176, D183, D190; KTD18). No screen measures first.
 * It measures the redesigned page, whose ingredients column starts at 1024 px (`hasAsideColumn`). The screen of today
 * keeps `TWO_COLUMN` (800 px) until `specs/008-cooking-mode/tasks.md` T-032 replaces it.
 *
 * @pattern Specification — one pure rule with every number of the open section
 */
import { snugButtonHeight, snugButtonWidth } from '@commise/ui/button';
import { fadeLength } from '@commise/ui/fading-scroller';
import { labelWidth } from '@commise/ui/label-fit';
import { ROOT_FONT_PX } from '@commise/ui/scaled-type';
import { typeRole } from '@commise/ui/typography';

import { frameEdges, pageLayout } from '../page/pageLayout.js';
import { isNarrowSideways, isSideways, type CookingRoom } from '../room/cookingRoom.js';
import type { DoneWords } from './doneRow.js';
import type { TrayRow } from './trayRows.js';
import { BELL_PX } from './barFit.js';
import { lineCount } from './lineCount.js';
import { isNarrowestPage, isNarrowPage } from './narrowPage.js';

const ceil4 = (px: number): number => Math.ceil(px / 4) * 4;
const button = (scale: number): number => snugButtonHeight(scale, 'mdSnug');
const footButton = (scale: number): number => snugButtonHeight(scale);

/** The size a role is drawn at. */
const fontPx = (role: 'caption' | 'body' | 'cardTitle' | 'bodyStrong', scale: number): number =>
    typeRole[role].size * scale;

/** The text column of a row in px, and the cook's text size. */
interface RowSpace {
    readonly width: number;
    readonly scale: number;
}

/**
 * The height of the name of a done row with the "Done … ago" line under it. On the narrowest page that line stands
 * after the cook's words, so only the name counts, in its tighter leading.
 *
 * @param name - The timer's name.
 * @param ago - The line under it.
 * @param space - The name's column, the text size and the page width.
 * @returns The height in px. Pure.
 */
export function doneNameHeight(
    name: string,
    ago: string,
    { width, scale, pageWidth }: RowSpace & { readonly pageWidth: number },
): number {
    const names = lineCount(name, 'interSemibold', fontPx('bodyStrong', scale), width);

    if (isNarrowestPage(pageWidth, scale)) {
        return names * 20 * scale;
    }

    return (names * 24 + lineCount(ago, 'interRegular', fontPx('caption', scale), width) * 20) * scale;
}

/**
 * The lines the words of a done row take, its range note included.
 *
 * @param words - What the row quotes.
 * @param space - The words' column and the text size.
 * @param label - The step's label, whose link stands behind the words.
 * @returns The count. Pure.
 */
export function doneWordsLinesOf({ lines, range }: DoneWords, { width, scale }: RowSpace, label?: string): number {
    const words = [...lines, ...(label === undefined ? [] : [label])].join(' ');

    return [words, range ?? '']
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
          readonly question: FootQuestion;
      };

/** Each side of a button's label, at every text size (D192). */
const LABEL_PAD_PX = 12;
/** Between two buttons of the question, in a row or a column. */
const BUTTON_GAP_PX = 8;

/** How wide a button is for its label. */
const labelledWidth = (label: string, scale: number): number =>
    labelWidth(label, 'interSemibold', fontPx('cardTitle', scale)) + 2 * LABEL_PAD_PX;

/** How many rows the question's buttons take: all in one, else Back by itself, else one above the other. */
function buttonRows(answers: number, all: number, width: number): 1 | 2 | 3 {
    if (all <= width) {
        return 1;
    }

    return answers <= width ? 2 : 3;
}

/** How many rows the buttons of a question take at a width. */
function questionRowsOf(question: FootQuestion, width: number, scale: number): 1 | 2 | 3 {
    const answers = labelledWidth(question.stop, scale) + BUTTON_GAP_PX + labelledWidth(question.keep, scale);

    return buttonRows(answers, labelledWidth(question.back, scale) + BUTTON_GAP_PX + answers, width);
}

/** How the Finish question's buttons stand: one row, with or without Back's arrow, or filled rows. */
export type QuestionForm = 'rowWithArrow' | 'row' | 'filled';

/**
 * The form of the buttons (D190, D219): Back loses its arrow before it takes a row of its own.
 *
 * @param question - The question's words and labels.
 * @param width - The buttons' area, in px.
 * @param scale - The cook's text size.
 * @returns The form. Pure.
 */
export function questionFormOf(question: FootQuestion, width: number, scale: number): QuestionForm {
    if (questionRowsOf(question, width, scale) > 1) {
        return 'filled';
    }

    const withArrow =
        snugButtonWidth(scale, question.back, true) +
        labelledWidth(question.stop, scale) +
        labelledWidth(question.keep, scale) +
        2 * BUTTON_GAP_PX;

    return withArrow <= width ? 'rowWithArrow' : 'row';
}

/**
 * The height of what stands under the open section (D190). The question's buttons stand in one row; Back loses its
 * arrow before a second row, so the arrow decides no height. Then Back takes a row of its own, and when the other two
 * still do not fit side by side, all three stand one above the other.
 *
 * @param input - The text size, and the question with its room.
 * @returns The height in px. Pure.
 */
export function footHeightOf(input: FootInput): number {
    const { scale } = input;

    if (input.question === undefined) {
        return footButton(scale);
    }

    const { width, question } = input;
    const rows = questionRowsOf(question, width, scale);
    const words = lineCount(question.words, 'interSemibold', fontPx('bodyStrong', scale), width) * 24 * scale;

    return words + 8 + rows * footButton(scale) + (rows - 1) * BUTTON_GAP_PX;
}

/** Between the bell, the name, the two buttons, and the row's end. */
const ROW_GAPS_PX = 40;
/** What a row takes from a name that stands above the buttons: the bell and its gaps. */
const UNDER_TAKEN_PX = 64;
const NARROWEST_TAKEN_PX = 60;

/** Where the two buttons of every done row stand. */
export interface DoneRowForm {
    readonly buttons: 'beside' | 'under';
    /** The width a name gets. */
    readonly nameWidth: number;
}

/**
 * One form for all done rows of the open section, so that they look alike (D197): the buttons stand under the name on
 * the narrow page, and upright when the longest word of any name does not fit beside them.
 *
 * @param names - The name of every done row.
 * @param buttons - The labels of a row's two buttons.
 * @param space - The room, and the width of a row.
 * @returns The place of the buttons and the width of a name. Pure.
 */
export function doneRowForm(
    names: readonly string[],
    { add, stop }: { readonly add: string; readonly stop: string },
    { room, width }: { readonly room: CookingRoom; readonly width: number },
): DoneRowForm {
    const { scale } = room;
    const pill = (label: string): number => Math.max(button(scale), labelledWidth(label, scale));
    const beside = width - BELL_PX - pill(add) - pill(stop) - ROW_GAPS_PX;
    const wordFits = (word: string): boolean =>
        labelWidth(word, 'interSemibold', fontPx('bodyStrong', scale)) <= beside;
    const under =
        !isSideways(room) &&
        (isNarrowPage(room.width, scale) || !names.every((name) => name.split(' ').every(wordFits)));

    return under
        ? {
              buttons: 'under',
              nameWidth: width - (isNarrowestPage(room.width, scale) ? NARROWEST_TAKEN_PX : UNDER_TAKEN_PX),
          }
        : { buttons: 'beside', nameWidth: beside };
}

/** What the open section is made from. */
export interface OpenLayoutInput {
    readonly room: CookingRoom;
    readonly rows: number;
    /** {@link doneRowForm} of the done rows. */
    readonly buttons: DoneRowForm['buttons'];
    /** {@link doneWordsLinesOf} of the first done row's words and label; 0 when no row is done. */
    readonly doneWordsLines: number;
    /** The lines of its range note, each lower than a line of the words. */
    readonly rangeLines?: number;
    /** {@link doneNameHeight} of the first done row; 0 when no row is done. */
    readonly nameHeight: number;
    /** {@link footHeightOf}. */
    readonly footHeight: number;
}

/** The open section: how high the whole dock may grow, and what is left of the page. */
export interface OpenLayout {
    /** The content decides the height below it. */
    readonly maxHeight: number;
    readonly step: 'shown' | 'hidden';
    readonly heading: 'ownRow' | 'withActions';
}

/**
 * The space above a row.
 *
 * @param kind - The row.
 * @param previous - The row before it, `undefined` for the first.
 * @param room - The room. The narrowest page and a narrow sideways one are tight.
 * @returns 8 or 12. Pure.
 */
export function trayRowPadOf(kind: TrayRow['kind'], previous: TrayRow['kind'] | undefined, room: CookingRoom): 8 | 12 {
    const tight = isNarrowestPage(room.width, room.scale) || isNarrowSideways(room);

    // A done row's own pad is 12, save on a tight page.
    if (previous === undefined) {
        return kind === 'done' && !tight ? 12 : 8;
    }

    if (kind === 'cancelled' || (kind === 'done' && tight)) {
        return previous === 'done' ? 12 : 8;
    }

    return 12;
}

/** The width of the cook's words in a done row of the open section. Pure. */
export const doneWordsWidthOf = (room: CookingRoom): number =>
    pageLayout(room).openSectionWidth - doneWordsInsetOf(room);

/**
 * The pad of the link under a done name.
 *
 * @param room - The room.
 * @returns 8; 4 on a narrow sideways page; 0 on the narrowest. Pure.
 */
export function doneLinkPadOf(room: CookingRoom): 0 | 4 | 8 {
    if (isNarrowestPage(room.width, room.scale)) {
        return 0;
    }

    return isNarrowSideways(room) ? 4 : 8;
}

/**
 * From the top of the first done row to the first line of the cook's words.
 *
 * @param room - The room.
 * @param nameHeight - {@link doneNameHeight} of the row.
 * @param buttons - Where the row's buttons stand.
 * @returns The height in px. Pure.
 */
export function doneWordsTopOf(room: CookingRoom, nameHeight: number, buttons: DoneRowForm['buttons']): number {
    const top = trayRowPadOf('done', undefined, room) + doneLinkPadOf(room);

    if (isNarrowSideways(room)) {
        return top + Math.max(nameHeight, button(room.scale));
    }

    if (isNarrowestPage(room.width, room.scale)) {
        return top + Math.max(BELL_PX, nameHeight) + 4 + button(room.scale) + 4;
    }

    return buttons === 'under'
        ? top + Math.max(BELL_PX, nameHeight) + 4 + button(room.scale) + 4
        : top + Math.max(nameHeight, button(room.scale));
}

/** How the open section sits on the page. Below 832 px of normal text a sideways page has one column. */
type Side = 'upright' | 'sideways' | 'narrowSideways';

function sideOf(room: CookingRoom): Side {
    if (!isSideways(room)) {
        return 'upright';
    }

    return isNarrowSideways(room) ? 'narrowSideways' : 'sideways';
}

/**
 * Where the cook's words of a done row start: the row's edge on a narrow page and on a narrow sideways one, else after
 * the bell and its gap.
 *
 * @param room - The room.
 * @returns The px from the row's edge. Pure.
 */
export function doneWordsInsetOf(room: CookingRoom): 0 | 60 {
    return isNarrowPage(room.width, room.scale) || sideOf(room) === 'narrowSideways' ? 0 : 60;
}

/** The row the dock may never cover. */
function topRowOf({ width, scale }: CookingRoom, side: Side): number {
    if (isNarrowPage(width, scale)) {
        return button(scale) + 8;
    }

    return button(scale) + (side !== 'upright' && width >= 640 * scale ? 12 : 16);
}

// The open section around its rows, as spec 17 gives it.
/** The heading row at normal text, and on the narrowest page at any size. */
const HEADING_PX = 48;
/** Upright: above the heading row. */
const ABOVE_HEADING_PX = 12;
/** Upright, between the rows and the buttons: at least this, or so many px for each step of the text size. */
const FOOT_GAP_PX = 16;
const FOOT_GAP_PER_SCALE = 18;
const NARROW_FOOT_GAP_PER_SCALE = 12;
/** Sideways: above the rows where the heading stands beside the buttons, and where it stands above the rows. */
const ABOVE_ROWS_NARROW_PX = 16;
const ABOVE_ROWS_WIDE_PX = 8;
const ROWS_TO_BUTTONS_PX = 8;
const UNDER_ROWS_PX = 12;

// The most the open part takes with no done row, as what it leaves of the page's height (spec 17).
const SIDEWAYS_LEFT_PX = 164;
const UPRIGHT_LEFT_PX = 212;
/** The narrowest page leaves the top row, the space above the step and the step's own lines. */
const NARROW_LEFT_PX = 80;
const NARROW_SPACE_PER_SCALE = 18;
const NARROW_STEP_PER_SCALE = 108;
const NARROW_LEAST_PX = 380;

/** The pads around the buttons of the dock, and the gap beside them. */
export interface FootPads {
    readonly top: number;
    readonly bottom: number;
    readonly gap: number;
}

/**
 * The one rule for the pads around the buttons while a timer section stands with them (spec 17).
 *
 * @param room - The room.
 * @returns The space above the buttons (0 where they stand beside a section that has its own heading row), under them,
 *   and beside them in a one-row dock. Pure.
 */
export function footPadsOf(room: CookingRoom): FootPads {
    const { bottom, gap } = frameEdges(room).dock;
    const side = sideOf(room);

    if (side === 'narrowSideways') {
        return { top: ROWS_TO_BUTTONS_PX, bottom, gap };
    }

    // Beside the section, nothing is drawn above the buttons.
    if (pageLayout(room).dockIsOneRow) {
        return { top: 0, bottom, gap };
    }

    const perScale = isNarrowPage(room.width, room.scale) ? NARROW_FOOT_GAP_PER_SCALE : FOOT_GAP_PER_SCALE;

    return { top: ceil4(Math.max(FOOT_GAP_PX, perScale * room.scale)), bottom, gap };
}

/** What the dock takes around the rows. Sideways the heading and, from 832 px, the foot stand beside the section. */
function chromeOf(room: CookingRoom, side: Side, footHeight: number): number {
    const { top, bottom } = footPadsOf(room);

    if (side !== 'upright') {
        return side === 'narrowSideways'
            ? ABOVE_ROWS_NARROW_PX + top + footHeight + bottom
            : ABOVE_ROWS_WIDE_PX + HEADING_PX + UNDER_ROWS_PX;
    }

    const heading = isNarrowPage(room.width, room.scale) ? HEADING_PX : button(room.scale);

    return ABOVE_HEADING_PX + heading + top + footHeight + bottom;
}

/** How high the dock may stand when the rows do not ask for more. */
function capOf({ width, height, scale }: CookingRoom, side: Side, atMost: number): number {
    if (side !== 'upright') {
        return side === 'narrowSideways' ? atMost : height - SIDEWAYS_LEFT_PX;
    }

    if (!isNarrowPage(width, scale)) {
        return height - UPRIGHT_LEFT_PX;
    }

    const left = NARROW_LEFT_PX + ceil4(NARROW_SPACE_PER_SCALE * scale) + NARROW_STEP_PER_SCALE * scale;

    return Math.max(NARROW_LEAST_PX, height - left);
}

/** The height that shows two whole lines of the first done row, or all of a lone row that is nearly there. */
function wantedOf(
    rows: number,
    { words, range }: { readonly words: number; readonly range: number },
    above: number,
    scale: number,
    fade: number,
): number {
    const lines = words + range;

    if (lines === 0) {
        return 0;
    }

    const heightOf = (count: number): number => (Math.min(count, words) * 24 + Math.max(0, count - words) * 20) * scale;
    const twoLines = above + heightOf(Math.min(2, lines)) + fade;
    const rowEnd = above + heightOf(lines) + 12;

    return rows === 1 && rowEnd - twoLines <= 13 ? rowEnd : twoLines;
}

/**
 * The open section grows until two whole lines of the first done row's words show, and the step gives way for it, down
 * to one line. When the first row and one line of its words do not fit beside that line, the step leaves.
 *
 * @param input - The room, the rows and the foot.
 * @returns The most the dock takes, the step and the heading. Pure.
 */
export function openLayout({
    room,
    rows,
    buttons,
    doneWordsLines,
    rangeLines = 0,
    nameHeight,
    footHeight,
}: OpenLayoutInput): OpenLayout {
    const { height, scale } = room;
    const side = sideOf(room);
    const topRow = topRowOf(room, side);
    const atMost = height - (topRow + ceil4(Math.max(16, 18 * scale)) + 36 * scale + 4);
    const above = chromeOf(room, side, footHeight) + doneWordsTopOf(room, nameHeight, buttons);
    const line = 24 * scale;
    const heading = side === 'narrowSideways' ? 'withActions' : 'ownRow';
    const fade = fadeLength(0, ROOT_FONT_PX * scale);
    // Sideways, the fade over the line counts too. Under a lone row of one line there is nothing to fade: 8 px stand
    // there.
    const belowLine = rows === 1 && doneWordsLines + rangeLines === 1 ? 8 : fade;
    const fadeUnder = side === 'narrowSideways' ? belowLine : 0;
    const oneLine = doneWordsLines + rangeLines > 0 ? line + fadeUnder : 0;

    if (above + oneLine > atMost) {
        return { maxHeight: height - topRow - (side === 'upright' ? 0 : 8), step: 'hidden', heading };
    }

    const wanted = wantedOf(rows, { words: doneWordsLines, range: rangeLines }, above, scale, fade);

    return { maxHeight: Math.min(atMost, Math.max(capOf(room, side, atMost), wanted)), step: 'shown', heading };
}
