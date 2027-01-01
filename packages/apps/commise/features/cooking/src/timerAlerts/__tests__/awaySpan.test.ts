import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { awaySpansAfter, endedWhileAway, type AwaySpan } from '../awaySpan.js';

const after = (...changes: readonly (readonly [string, number])[]): readonly AwaySpan[] =>
    changes.reduce<readonly AwaySpan[]>((spans, [state, at]) => awaySpansAfter(spans, state, at), []);

describe('awaySpansAfter', () => {
    it('opens a span at background and closes it at the return', () => {
        expect(after(['background', 10], ['active', 20])).toEqual([{ from: 10, to: 20 }]);
    });

    it('counts inactive as in front: it opens nothing and closes nothing', () => {
        expect(after(['inactive', 5])).toEqual([]);
        expect(after(['background', 10], ['inactive', 15])).toEqual([{ from: 10, to: undefined }]);
    });

    it('keeps the first start of a span that is told twice', () => {
        expect(after(['background', 10], ['background', 12])).toEqual([{ from: 10, to: undefined }]);
    });
});

describe('endedWhileAway', () => {
    it.each([
        { end: 10_500, silent: false, why: '0.5 s after leaving' },
        { end: 11_000, silent: true, why: '1 s after leaving' },
        { end: 19_000, silent: true, why: '1 s before the return' },
        { end: 19_500, silent: false, why: '0.5 s before the return' },
    ])('is $silent for an end $why', ({ end, silent }) => {
        expect(endedWhileAway([{ from: 10_000, to: 20_000 }], end)).toBe(silent);
    });

    it('counts a span that is still open', () => {
        expect(endedWhileAway([{ from: 10_000, to: undefined }], 500_000)).toBe(true);
    });

    it('is true only for an end at least 1 s inside one span', () => {
        const instant = fc.integer({ min: 0, max: 100_000 });
        const span = fc.tuple(instant, fc.option(instant, { nil: undefined })).map(([from, length]) => ({
            from,
            to: length === undefined ? undefined : from + length,
        }));

        fc.assert(
            fc.property(fc.array(span, { maxLength: 4 }), instant, (spans, end) => {
                const inside = spans.some(
                    ({ from, to }) => end - from >= 1000 && (to === undefined || to - end >= 1000),
                );

                expect(endedWhileAway(spans, end)).toBe(inside);
            }),
        );
    });
});

describe('awaySpansAfter', () => {
    it('keeps each time away as its own span', () => {
        let spans = awaySpansAfter([], 'background', 10);
        spans = awaySpansAfter(spans, 'active', 20);
        spans = awaySpansAfter(spans, 'background', 30);
        spans = awaySpansAfter(spans, 'active', 40);

        expect(spans).toEqual([
            { from: 10, to: 20 },
            { from: 30, to: 40 },
        ]);
    });
});
