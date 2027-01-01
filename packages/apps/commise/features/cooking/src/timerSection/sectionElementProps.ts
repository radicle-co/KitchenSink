/**
 * @module sectionElementProps — the words each closed bar is drawn with, once the fit is decided. One home for both
 * platforms' factories.
 */
import type { BarForm } from './barFit.js';
import type { SectionBar } from './sectionView.js';
import type { DoneBarProps, TimerBarProps } from './sectionProps.js';

type CountingBar = Extract<SectionBar, { kind: 'counting' }>;
type WaitingBar = Extract<SectionBar, { kind: 'done' | 'ringing' }>;

/** As `barFit` measures a line: its parts, one sentence each. */
const joined = (parts: readonly (string | undefined)[]): string =>
    parts.filter((part) => part !== undefined).join('. ');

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
    const several = bar.waiting !== undefined;
    const names = bar.names.map((labels) => labels[form.name === 'short' ? 1 : 0] ?? labels[0]).join(', ');
    const action = (form.action === 'short' ? bar.action[1] : undefined) ?? bar.action[0];
    const lead = several ? bar.doneWord : bar.recipe;
    const ago = form.ago ? bar.ago : undefined;
    const before = joined(several ? [lead, ago] : [ago, lead]);
    const lines = form.action === 'ownRow' ? [before, action] : [joined(before === '' ? [action] : [before, action])];

    return {
        name: form.name === 'none' ? (bar.waiting ?? names) : names,
        nameRole: form.nameRole,
        doneWord: several ? undefined : bar.doneWord,

        lines: lines.filter((line) => line !== ''),
    };
}
