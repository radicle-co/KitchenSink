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
const BELL_PX = 48;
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

/** The height of the bar's row on native at the cook's text size, the web's `min-h-[max(48px,1.5rem+16px)]`. Pure. */
export const barRowHeight = (scale: number): number => Math.max(48, 24 * scale + 16);

/** Parts of one line of a waiting bar, one sentence each. Pure. */
const sentences = (parts: readonly (string | undefined)[]): string =>
    parts.filter((part) => part !== undefined && part !== '').join('. ');

type WaitingBar = Extract<SectionBar, { kind: 'done' | 'ringing' }>;

/**
 * What stands before the action of a done or ringing bar: "done" for several names, else the other recipe, and how
 * long ago.
 *
 * @param bar - The closed bar.
 * @param ago - "2 min ago", when it is drawn.
 * @returns The words, empty when there are none. Pure.
 */
export const beforeActionOf = (bar: WaitingBar, ago: string | undefined): string =>
    sentences(bar.waiting === undefined ? [ago, bar.recipe] : [bar.doneWord, ago]);

/**
 * The action on one line with what stands before it, as it is measured and as it is drawn.
 *
 * @param bar - The closed bar.
 * @param ago - "2 min ago", when it is drawn.
 * @param action - The action's label.
 * @returns The line. Pure.
 */
export const actionLineOf = (bar: WaitingBar, ago: string | undefined, action: string): string =>
    sentences([beforeActionOf(bar, ago), action]);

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
    if (nameWidth(bar.names.map(([first]) => first).join(', ')) <= room) {
        return 'inline';
    }

    if (bar.waiting !== undefined) {
        return 'none';
    }

    return bar.names.at(0)?.at(1) === undefined ? 'inline' : 'short';
}

/** The done or ringing bar: the bell, the name with "done" and the count, and the action under them. */
function doneForm(bar: WaitingBar, space: BarSpace): BarForm {
    const { scale } = space;
    const room = space.width - BELL_PX - BELL_GAP_PX;
    const gap = lineGap('timerFigure', scale);
    const nameRole = isNarrowPage(space.pageWidth, scale) ? 'timerNameNarrow' : 'timerFigure';
    const several = bar.waiting !== undefined;
    const done = several ? 0 : gap / 2 + widthOf(bar.doneWord, 'interSemibold', 'bodyStrong', scale);
    const nameWidth = (label: string): number => widthOf(label, 'manropeSemibold', nameRole, scale) + done;
    const name = doneName(bar, room, nameWidth);
    const shown = bar.names.map((labels) => labels[name === 'short' ? 1 : 0] ?? labels[0]).join(', ');
    const count =
        name === 'none'
            ? 'none'
            : (countForms(bar, scale).find(({ width: own }) => nameWidth(shown) + gap + own <= room)?.form ?? 'none');
    const fits = (ago: string | undefined, action: string): boolean =>
        widthOf(actionLineOf(bar, ago, action), 'interSemibold', 'bodyStrong', scale) <= room;
    const [long] = bar.action;
    const short = bar.action.at(1);
    const fixed = { count, name, nameRole } as const;

    if (bar.kind === 'done') {
        return { ...fixed, action: fits(undefined, long) ? 'inline' : 'ownRow', ago: fits(bar.ago, long) };
    }

    if (fits(undefined, long)) {
        return { ...fixed, action: 'inline', ago: false };
    }

    return { ...fixed, action: short !== undefined && fits(undefined, short) ? 'short' : 'ownRow', ago: false };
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
