/**
 * The rule that picks the limits, written before any result is seen: first the honest rewrites and the whole copies,
 * then the run that finds the most copied steps.
 *
 * @pattern Specification
 */
import type { Limits } from './limits.js';

/** What one run size with one pair of limits did. Whole counts, so that no edge is a matter of rounding. */
export interface TableRow {
    readonly size: Limits['size'];
    readonly whole: number;
    readonly step: number;
    readonly honestRefused: number;
    readonly honestJudged: number;
    /** Whole copies with every tenth word changed that no limit refused. */
    readonly wholeCopiesMissed: number;
    /** Single copied steps with every tenth word changed that a limit refused. */
    readonly stepsFound: number;
    readonly stepCopies: number;
}

/** The usual run: a step limit above this one at this size is printed and never taken. */
const USUAL_SIZE = 5;
const USUAL_MOST_STEP = 0.4;
/** About equal, in found steps of 100: the usual run then wins. */
const ABOUT_EQUAL = 5;

const holds = (row: TableRow): boolean =>
    row.honestJudged > 0 &&
    row.honestRefused * 100 <= row.honestJudged &&
    row.wholeCopiesMissed === 0 &&
    !(row.size === USUAL_SIZE && row.step > USUAL_MOST_STEP);

const foundIn100 = ({ stepsFound, stepCopies }: TableRow): number => (stepsFound * 100) / Math.max(1, stepCopies);

/** More steps found, then the looser limits, then the longer run. */
const better = (a: TableRow, b: TableRow): number =>
    foundIn100(b) - foundIn100(a) || b.whole - a.whole || b.step - a.step || b.size - a.size;

/** @returns The row to take, or `undefined` when none holds: that goes back to the product owner. Pure. */
export function chooseLimits(rows: readonly TableRow[]): TableRow | undefined {
    const ranked = rows.filter(holds).sort(better);
    const best = ranked.at(0);
    const usual = ranked.find((row) => row.size === USUAL_SIZE);

    return usual !== undefined && best !== undefined && foundIn100(best) - foundIn100(usual) <= ABOUT_EQUAL
        ? usual
        : best;
}
