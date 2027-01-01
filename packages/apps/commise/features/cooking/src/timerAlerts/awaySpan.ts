/**
 * @module awaySpan — when Commise was away (background until the return), and whether a timer ended inside that time
 * (plan 0020, KTD5). Pure. The iPhone's `inactive` (control center) counts as in front.
 */

/** How far inside a span an end must lie. An iPhone cuts to whole seconds and Android notices "away" late. */
const EDGE_MS = 1000;

/** One time away. `to` is `undefined` while it lasts. */
export interface AwaySpan {
    readonly from: number;
    readonly to: number | undefined;
}

/**
 * The spans after the app reports a state.
 *
 * @param spans - The spans so far, oldest first.
 * @param state - The app state: `background` opens a span, `active` closes it, any other changes nothing.
 * @param nowMs - The clock, in ms.
 * @returns The new spans. Pure.
 */
export function awaySpansAfter(spans: readonly AwaySpan[], state: string, nowMs: number): readonly AwaySpan[] {
    const last = spans.at(-1);
    const open = last !== undefined && last.to === undefined;

    if (state === 'background' && !open) {
        return [...spans, { from: nowMs, to: undefined }];
    }

    if (state === 'active' && open) {
        return [...spans.slice(0, -1), { from: last.from, to: nowMs }];
    }

    return spans;
}

/**
 * Whether an end lies well inside a time away, so the phone's alert is the signal for it. At an edge the app rings too.
 *
 * @param spans - The times away.
 * @param endMs - When the timer ended.
 * @returns `true` when the end lies at least 1 s inside one span. Pure.
 */
export function endedWhileAway(spans: readonly AwaySpan[], endMs: number): boolean {
    return spans.some(({ from, to }) => endMs >= from + EDGE_MS && (to === undefined || endMs <= to - EDGE_MS));
}
