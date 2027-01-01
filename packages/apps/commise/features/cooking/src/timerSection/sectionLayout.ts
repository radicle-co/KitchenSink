/** @module sectionLayout — what the open section does with the room: its limit, its heading and a done row's buttons. */
import { fillTemplate } from '@commise/i18n';
import { snugButtonWidth } from '@commise/ui/button';
import { labelWidth } from '@commise/ui/label-fit';
import { typeRole } from '@commise/ui/typography';

import { pageLayout } from '../page/pageLayout.js';
import type { CookingRoom } from '../room/cookingRoom.js';
import {
    doneNameHeight,
    doneRowForm,
    doneWordsWidthOf,
    doneWordsLinesOf,
    doneWordsTopOf,
    footHeightOf,
    openLayout,
    type DoneRowForm,
    type FootQuestion,
    type OpenLayout,
} from './openLayout.js';
import { fourRows, type FourRowsRow } from './fourRows.js';
import { lineCount } from './lineCount.js';
import { isNarrowPage } from './narrowPage.js';
import { agoText } from './timeText.js';
import type { TimerSectionModel } from './useTimerSection.js';
import type { TrayRow } from './trayRows.js';

/** The longest "Done ... ago" a timer can reach, so that time passing never moves the page. */
const LONGEST_AGO_MS = (10 * 60 + 55) * 60 * 1000;

/** The column of the time at 100% text (6.25rem), and the gap between a live row's parts. */
const TIME_COLUMN_PX = 100;
const ROW_GAP_PX = 12;

/** A running or paused row as the lines it is drawn with. */
function liveRowOf({ name, place }: TrayRow, room: CookingRoom): FourRowsRow {
    const { width, scale } = room;
    const section = pageLayout(room).openSectionWidth;
    const buttons = 2 * snugButtonWidth(scale, undefined, false, 'mdSnug');
    const words = isNarrowPage(width, scale) ? section : section - TIME_COLUMN_PX * scale - 3 * ROW_GAP_PX - buttons;
    const namePx = typeRole.bodyStrong.size * scale;
    const placePx = typeRole.meta.size * scale;
    const line = place.label;
    const gap = Math.ceil(Math.max(16, 12 * scale) / 4) * 4;
    const oneLine =
        labelWidth(name, 'interSemibold', namePx) +
        (line === undefined ? 0 : gap + labelWidth(line, 'interRegular', placePx));

    return {
        kind: 'live',
        nameLines: lineCount(name, 'interSemibold', namePx, words),
        placeLines: line === undefined ? 0 : lineCount(line, 'interRegular', placePx, words),
        fitsOneLine: oneLine <= words,
    };
}

/** A done row as the lines it is drawn with. */
function doneFourRowOf(
    row: Extract<TrayRow, { kind: 'done' }>,
    form: DoneRowForm,
    copy: TimerSectionModel['copy'],
    room: CookingRoom,
): Extract<FourRowsRow, { kind: 'done' }> {
    const { scale } = room;
    const space = { width: doneWordsWidthOf(room), scale };
    const nameHeight = doneNameHeight(row.name, doneAgoOf(copy), {
        width: form.nameWidth,
        scale,
        pageWidth: room.width,
    });

    return {
        kind: 'done',
        wordsTop: doneWordsTopOf(room, nameHeight, form.buttons),
        wordsLines: doneWordsLinesOf({ ...row.words, range: undefined }, space, row.place.label),
        rangeLines: doneWordsLinesOf({ lines: [], range: row.words.range }, space),
        agoLines: lineCount(doneAgoOf(copy), 'interRegular', typeRole.caption.size * scale, space.width),
    };
}

/** The longest "Done … ago" line, so that time passing never moves the page. */
const doneAgoOf = (copy: TimerSectionModel['copy']): string =>
    fillTemplate(copy.section.tray.doneAgo, { ago: agoText(LONGEST_AGO_MS, copy.section.ago) ?? '' });

/**
 * The layout of the open section.
 *
 * @param rows - The section's rows.
 * @param copy - The words the rows are drawn with.
 * @param room - The room.
 * @param question - The Finish question, while it stands in the place of Back and Next step.
 * @returns The place of the done rows' buttons, the height of four rows, and the limit, the step and the heading of
 *     {@link openLayout}. Pure.
 */
export function sectionLayoutOf(
    rows: readonly TrayRow[],
    copy: TimerSectionModel['copy'],
    room: CookingRoom,
    question?: FootQuestion,
): OpenLayout & { readonly buttons: 'beside' | 'under'; readonly rowsMaxHeight: number | undefined } {
    const width = pageLayout(room).openSectionWidth;
    const done = rows.flatMap((row) => (row.kind === 'done' ? [row] : []));
    const first = done.at(0);
    const form = doneRowForm(
        done.map(({ name }) => name),
        { add: copy.cooking.alarm.add5, stop: copy.section.tray.stop },
        { room, width },
    );
    const words = first === undefined ? undefined : doneFourRowOf(first, form, copy, room);
    const layout = openLayout({
        room,
        rows: rows.length,
        buttons: form.buttons,
        doneWordsLines: words?.wordsLines ?? 0,
        rangeLines: words?.rangeLines ?? 0,
        nameHeight:
            first === undefined
                ? 0
                : doneNameHeight(first.name, doneAgoOf(copy), {
                      width: form.nameWidth,
                      scale: room.scale,
                      pageWidth: room.width,
                  }),
        footHeight: footHeightOf(
            question === undefined ? { scale: room.scale } : { scale: room.scale, width, question },
        ),
    });

    const drawn = rows.map((row): FourRowsRow => {
        if (row.kind === 'done') {
            return doneFourRowOf(row, form, copy, room);
        }

        return row.kind === 'cancelled' ? { kind: 'cancelled' } : liveRowOf(row, room);
    });

    return { buttons: form.buttons, rowsMaxHeight: fourRows(drawn, room), ...layout };
}
