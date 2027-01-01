/** @module sectionLayout — what the open section does with the room: its limit, its heading and a done row's buttons. */
import { fillTemplate } from '@commise/i18n';

import { pageLayout } from '../page/pageLayout.js';
import type { CookingRoom } from '../room/cookingRoom.js';
import {
    doneNameHeight,
    doneRowForm,
    doneWordsWidthOf,
    doneWordsLinesOf,
    footHeightOf,
    openLayout,
    type OpenLayout,
} from './openLayout.js';
import { agoText } from './timeText.js';
import type { TimerSectionModel } from './useTimerSection.js';
import type { TrayRow } from './trayRows.js';

/** The longest "Done ... ago" a timer can reach, so that time passing never moves the page. */
const LONGEST_AGO_MS = (10 * 60 + 55) * 60 * 1000;

/**
 * The layout of the open section.
 *
 * @param rows - The section's rows.
 * @param copy - The words the rows are drawn with.
 * @param room - The room.
 * @returns The place of the done rows' buttons, and the limit, the step and the heading of {@link openLayout}. Pure.
 */
export function sectionLayoutOf(
    rows: readonly TrayRow[],
    copy: TimerSectionModel['copy'],
    room: CookingRoom,
): OpenLayout & { readonly buttons: 'beside' | 'under' } {
    const width = pageLayout(room).openSectionWidth;
    const done = rows.flatMap((row) => (row.kind === 'done' ? [row] : []));
    const first = done.at(0);
    const form = doneRowForm(
        done.map(({ name }) => name),
        { add: copy.cooking.alarm.add5, stop: copy.section.tray.stop },
        { room, width },
    );
    const space = { width: doneWordsWidthOf(room), scale: room.scale };
    const ago = agoText(LONGEST_AGO_MS, copy.section.ago);
    const layout = openLayout({
        room,
        rows: rows.length,
        buttons: form.buttons,
        doneWordsLines: first === undefined ? 0 : doneWordsLinesOf(first.words, space),
        nameHeight:
            first === undefined
                ? 0
                : doneNameHeight(first.name, fillTemplate(copy.section.tray.doneAgo, { ago: ago ?? '' }), {
                      width: form.nameWidth,
                      scale: room.scale,
                      pageWidth: room.width,
                  }),
        footHeight: footHeightOf({ scale: room.scale }),
    });

    return { buttons: form.buttons, ...layout };
}
