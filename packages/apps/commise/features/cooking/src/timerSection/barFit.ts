/**
 * @module barFit — what gives way in the closed section when its parts do not fit, by arithmetic on the font's widths
 * (R15, R23, R50; spec 7 and 8). A name is never cut.
 *
 * @pattern Specification — one pure rule: each part takes its next form only when the one before does not fit
 */
import { labelWidth, type LabelFace } from '@commise/ui/label-fit';
import { gapFor } from '@commise/ui/gap';
import { typeRole } from '@commise/ui/typography';

import { isNarrowPage } from './narrowPage.js';
import type { BarNameRole } from './sectionProps.js';

import type { SectionBar } from './sectionView.js';

/** From this text size on, a name that does not fit leaves the bar in place of taking its own line. */
const LARGE_TEXT_SCALE = 1.5;

/** The roles the bar is set in. */
type BarRole = 'timerFigure' | 'timerName' | 'timerNameNarrow' | 'caption' | 'bodyStrong';

/** The bell of a done bar, and the gap after it (spec 7). */
export const BELL_PX = 48;
const BELL_GAP_PX = 12;
/** The clock of the count, as `BarCountClock` draws it. */
export const BAR_CLOCK_PX = 16;
/** Between the clock and its number. */
const CLOCK_GAP_PX = 8;

/** The room of the bar: its content width, the width of the page, and the cook's text size. */
export interface BarSpace {
    readonly width: number;
    readonly pageWidth: number;
    readonly scale: number;
}

/** How the closed bar is drawn. */
export interface BarForm {
    readonly count: 'words' | 'clock' | 'none';
    /** `short`: the second label stands for the name. `none`: no name; a done bar draws `waiting` for it. */
    readonly name: 'inline' | 'ownRow' | 'short' | 'none';
    /** The type role the name is set in, and was measured in. */
    readonly nameRole: BarNameRole;
    readonly action: 'inline' | 'short' | 'ownRow';
    /** Whether "2 min ago" stands before the action. */
    readonly ago: boolean;
}

type WaitingBar = Extract<SectionBar, { kind: 'done' | 'ringing' }>;

/** The width of words set in a type role at the cook's text size. */
const widthOf = (text: string, face: LabelFace, role: BarRole, scale: number): number =>
    labelWidth(text, face, typeRole[role].size * scale);

/** The gap between the parts of one line: by its largest item (spec 4). */
const lineGap = (role: BarRole, scale: number): number => gapFor('between', typeRole[role].lineHeight * scale);

/** The forms of the count with their widths, longest first. None when there is one timer. */
function countForms(bar: SectionBar, scale: number): readonly { form: 'words' | 'clock'; width: number }[] {
    if (bar.count === undefined) {
        return [];
    }

    const clock = BAR_CLOCK_PX * scale + CLOCK_GAP_PX;

    return [
        { form: 'words', width: widthOf(bar.count.words, 'interSemibold', 'caption', scale) },
        { form: 'clock', width: clock + widthOf(String(bar.count.n), 'interSemibold', 'caption', scale) },
    ];
}

/** The running or paused bar: time, "paused", name, count on one line. */
function countingForm(bar: Extract<SectionBar, { kind: 'counting' }>, space: BarSpace): BarForm {
    const { width, scale } = space;
    const nameRole = isNarrowPage(space.pageWidth, scale) ? 'timerNameNarrow' : 'timerName';
    const gap = lineGap('timerFigure', scale);
    const time =
        widthOf(bar.time, 'manropeSemibold', 'timerFigure', scale) +
        (bar.pausedWord === undefined ? 0 : gap + widthOf(bar.pausedWord, 'interSemibold', 'bodyStrong', scale));
    const nameWidth = (label: string): number => widthOf(label, 'manropeSemibold', nameRole, scale);
    const [name] = bar.name;
    const short = bar.name.at(1);
    const counts = countForms(bar, scale);
    const fixed = { action: 'inline', ago: false, nameRole } as const;
    const beside = (part: number) => counts.find(({ width: own }) => time + part + gap + own <= width)?.form;

    for (const { form, width: own } of counts) {
        if (time + gap + nameWidth(name) + gap + own <= width) {
            return { ...fixed, count: form, name: 'inline' };
        }
    }

    if (counts.length === 0 && time + gap + nameWidth(name) <= width) {
        return { ...fixed, count: 'none', name: 'inline' };
    }

    const alone = beside(0) ?? 'none';

    if (scale >= LARGE_TEXT_SCALE) {
        return { ...fixed, count: alone, name: 'none' };
    }

    if (nameWidth(name) <= width) {
        return { ...fixed, count: alone, name: 'ownRow' };
    }

    if (short !== undefined && time + gap + nameWidth(short) <= width) {
        return { ...fixed, count: beside(gap + nameWidth(short)) ?? 'none', name: 'short' };
    }

    return { ...fixed, count: alone, name: 'none' };
}

/** A name for one waiting timer stays, in its short form or wrapped (spec 7); several give way to `waiting`. */
function doneName(bar: WaitingBar, room: number, nameWidth: (label: string) => number): BarForm['name'] {
    const [long] = bar.name;

    if (nameWidth(long) <= room) {
        return 'inline';
    }

    if (bar.waiting !== undefined) {
        return 'none';
    }

    return bar.name.at(1) === undefined ? 'inline' : 'short';
}

/** The done or ringing bar: the bell, the name with "done" and the count, and the action under them. */
function doneForm(bar: WaitingBar, space: BarSpace): BarForm {
    const { scale } = space;
    const room = space.width - BELL_PX - BELL_GAP_PX;
    const gap = lineGap('timerFigure', scale);
    const nameRole = isNarrowPage(space.pageWidth, scale) ? 'timerNameNarrow' : 'timerFigure';
    const done = bar.waiting !== undefined ? 0 : gap / 2 + widthOf(bar.doneWord, 'interSemibold', 'bodyStrong', scale);
    const nameWidth = (label: string): number => widthOf(label, 'manropeSemibold', nameRole, scale) + done;
    const name = doneName(bar, room, nameWidth);
    const shown = bar.name[name === 'short' ? 1 : 0] ?? bar.name[0];
    const count =
        name === 'none'
            ? 'none'
            : (countForms(bar, scale).find(({ width: own }) => nameWidth(shown) + gap + own <= room)?.form ?? 'none');
    const fits = (line: string): boolean => widthOf(line, 'interSemibold', 'bodyStrong', scale) <= room;
    const fixed = { count, name, nameRole } as const;
    const { plain, withAgo } = bar.lines;

    if (bar.kind === 'done') {
        return { ...fixed, action: fits(plain.inline) ? 'inline' : 'ownRow', ago: fits(withAgo.inline) };
    }

    if (fits(plain.inline)) {
        return { ...fixed, action: 'inline', ago: false };
    }

    return { ...fixed, action: bar.shortLine !== undefined && fits(bar.shortLine) ? 'short' : 'ownRow', ago: false };
}

/**
 * How the closed bar is drawn in its room.
 *
 * @param bar - The closed bar's words.
 * @param space - The bar's content width and the text size.
 * @returns The form of each part. Pure.
 */
export function barFit(bar: SectionBar, space: BarSpace): BarForm {
    return bar.kind === 'counting' ? countingForm(bar, space) : doneForm(bar, space);
}
