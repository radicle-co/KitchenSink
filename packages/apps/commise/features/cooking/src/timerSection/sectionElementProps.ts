/**
 * @module sectionElementProps — the words each closed bar is drawn with, once the fit is decided. One home for both
 * platforms' factories.
 */
import type { BarForm } from './barFit.js';
import type { SectionBar } from './sectionView.js';
import type { DoneBarProps, TimerBarProps } from './sectionProps.js';

type CountingBar = Extract<SectionBar, { kind: 'counting' }>;
type WaitingBar = Extract<SectionBar, { kind: 'done' | 'ringing' }>;

/**
 * The words of the running or paused bar.
 *
 * @param bar - The closed bar.
 * @param form - What fits.
 * @returns The bar's words. Pure.
 */
export function countingPropsOf(
    bar: CountingBar,
    form: BarForm,
): Pick<TimerBarProps, 'time' | 'timeInk' | 'fill' | 'fraction' | 'spoken'> & {
    readonly name: string | undefined;
    readonly pausedWord: string | undefined;
} {
    const name = form.name === 'none' ? undefined : (bar.name[form.name === 'short' ? 1 : 0] ?? bar.name[0]);

    return {
        time: bar.time,
        name,
        timeInk: bar.pausedWord === undefined ? 'ink' : 'inkSoft',
        fill: bar.pausedWord === undefined ? 'progressFill' : 'lineControl',

        pausedWord: bar.pausedWord,
        fraction: bar.fraction,
        spoken: bar.spoken,
    };
}

/**
 * The name, "done" and the rows under them of a done or ringing bar.
 *
 * @param bar - The closed bar.
 * @param form - What fits.
 * @returns The words. Pure.
 */
export function doneBarTextOf(
    bar: WaitingBar,
    form: BarForm,
): Pick<DoneBarProps, 'name' | 'nameRole' | 'doneWord' | 'lines'> {
    const short = form.action === 'short' ? bar.shortLine : undefined;
    const names = bar.name[form.name === 'short' ? 1 : 0] ?? bar.name[0];
    const line = form.ago ? bar.lines.withAgo : bar.lines.plain;
    const lines = form.action === 'ownRow' ? [line.before, bar.action] : [short ?? line.inline];

    return {
        name: form.name === 'none' ? (bar.waiting ?? names) : names,
        nameRole: form.nameRole,
        doneWord: bar.waiting === undefined ? bar.doneWord : undefined,
        lines: lines.filter((text): text is string => text !== undefined && text !== ''),
    };
}
