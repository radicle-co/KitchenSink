/**
 * @module barFit — what gives way in the closed section when its parts do not fit, by arithmetic on the font's widths
 * (R15, R23, R50; spec 7 and 8). A name is never cut.
 *
 * @pattern Specification — one pure rule: each part takes its next form only when the one before does not fit
 */
import { labelWidth, type LabelFace } from '@commise/ui/label-fit';
import { gapFor } from '@commise/ui/tokens/gapFor';
import { typeRole } from '@commise/ui/tokens/typography';

import type { SectionBar } from './sectionView.js';

/** From this text size on, a name that does not fit leaves the bar in place of taking its own line. */
export const LARGE_TEXT_SCALE = 1.5;

/** The roles the bar is set in. */
type BarRole = 'timerFigure' | 'timerName' | 'caption' | 'body' | 'cardTitle';

/** Up to this page width per unit of text scale, a done bar is set at the body size (the mockup's narrow page). */
const NARROW_PAGE_PX = 240;
/** The page's side margins, which stand between the page width and the bar's content width. */
const PAGE_MARGINS_PX = 32;
/** The bell of a done bar, and the gap after it (spec 7). */
const BELL_PX = 48;
const BELL_GAP_PX = 12;
/** Between the clock and its number. */
const CLOCK_GAP_PX = 8;

/** The room of the bar: its content width in px, and the cook's text size. */
export interface BarSpace {
    readonly width: number;
    readonly scale: number;
}

/** How the closed bar is drawn. */
export interface BarForm {
    readonly count: 'words' | 'clock' | 'none';
    /** `step`: "Step 4" stands for the name. `none`: no name, or "2 timers" for two that do not fit. */
    readonly name: 'inline' | 'ownRow' | 'step' | 'none';
    readonly action: 'inline' | 'short' | 'ownRow';
    /** Whether "2 min ago" stands before the action. */
    readonly ago: boolean;
}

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

    const clock = typeRole.caption.size * scale + CLOCK_GAP_PX;

    return [
        { form: 'words', width: widthOf(bar.count.words, 'interSemibold', 'caption', scale) },
        { form: 'clock', width: clock + widthOf(String(bar.count.n), 'interSemibold', 'caption', scale) },
    ];
}

/** The running or paused bar: time, "paused", name, count on one line. */
function countingForm(bar: Extract<SectionBar, { kind: 'counting' }>, { width, scale }: BarSpace): BarForm {
    const gap = lineGap('timerFigure', scale);
    const time =
        widthOf(bar.time, 'manropeSemibold', 'timerFigure', scale) +
        (bar.pausedWord === undefined ? 0 : gap + widthOf(bar.pausedWord, 'interSemibold', 'body', scale));
    const nameWidth = (label: string): number => widthOf(label, 'manropeSemibold', 'timerName', scale);
    const [name, step] = bar.name;
    const counts = countForms(bar, scale);
    const fixed = { action: 'inline', ago: false } as const;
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

    if (step !== undefined && time + gap + nameWidth(step) <= width) {
        return { ...fixed, count: beside(gap + nameWidth(step)) ?? 'none', name: 'step' };
    }

    return { ...fixed, count: alone, name: 'none' };
}

/** The done or ringing bar: the bell, the name with "done" and the count, and the action under them. */
function doneForm(bar: Extract<SectionBar, { kind: 'done' | 'ringing' }>, { width, scale }: BarSpace): BarForm {
    const room = width - BELL_PX - BELL_GAP_PX;
    const gap = lineGap('timerFigure', scale);
    const one = bar.names.length === 1;
    const done = one ? gap / 2 + widthOf(bar.doneWord, 'interSemibold', 'cardTitle', scale) : 0;
    const role = width + PAGE_MARGINS_PX <= NARROW_PAGE_PX * scale ? 'body' : 'timerFigure';
    const nameWidth = (label: string): number => widthOf(label, 'manropeSemibold', role, scale) + done;
    const actionWidth = (text: string): number =>
        widthOf(one ? text : `${bar.doneWord}. ${text}`, 'interSemibold', 'body', scale);
    const full = bar.names.map(([first]) => first).join(', ');
    const step = one ? bar.names[0]?.[1] : undefined;
    // The bell and the name (or "Step 4") always stay for one timer (spec 7): a name that fits nowhere wraps.
    const name = nameWidth(full) <= room ? 'inline' : step !== undefined ? 'step' : one ? 'inline' : 'none';
    const shown = name === 'inline' ? nameWidth(full) : name === 'step' && step !== undefined ? nameWidth(step) : 0;
    const count = countForms(bar, scale).find(({ width: own }) => shown + gap + own <= room)?.form ?? 'none';
    const [long, short] = bar.action;

    if (bar.kind === 'done') {
        return {
            count,
            name,
            action: actionWidth(long) <= room ? 'inline' : 'ownRow',
            ago: actionWidth(`${bar.ago}. ${long}`) <= room,
        };
    }

    const action =
        actionWidth(long) <= room ? 'inline' : short !== undefined && actionWidth(short) <= room ? 'short' : 'ownRow';

    return { count, name, action, ago: false };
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
