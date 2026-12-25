/**
 * `sourceStatementPaidSite.yaml` brings the "From a paid website" row into the sheet's viewport before it taps it,
 * through the shared subflow `common/scrollSheetRowAboveFooter.yaml`.
 *
 * At the largest text the sheet body is a scroll area (about y 123 to 515) over a pinned footer (from 565), and the
 * row starts at y 800 (`readings/ku20/radio`). Maestro's iOS tree lists it anyway, so `assertVisible` passes and a
 * centre tap lands on nothing: no radio is checked. The subflow swipes the sheet body in a small capped loop WHILE THE
 * ROW BELOW THE TARGET is not above the footer's first line. When that row's top is above the footer, the target (one
 * row tall, above it) has its top a whole row clear of the 515 to 565 band where a tap near the top would miss. The
 * loop runs zero times when the layout already fits, and nothing moves after it. The row's own `assertVisible` sits
 * between the call and the tap: it moves nothing, and on Android it proves the row is in the tree after the scroll.
 * Exactly that one step may sit there.
 *
 * Mutation: cap 0, cap over the maximum, `times` as an expression, the stop anchored on TARGET, no settle, a swipe
 * after the loop, a centre tap, a tap point over 10%, a swipe or a scroll between the call and the tap, and the
 * assert changed or removed each turn a case red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FLOW_ROOT, REPO_ROOT, callsSettleStep, isRecord, parseFlow } from './maestroFlowYaml.js';

const COMMON = `${FLOW_ROOT}/recipes/common`;
const SUBFLOW = `${COMMON}/scrollSheetRowAboveFooter.yaml`;
const FILE = `${FLOW_ROOT}/recipes/sourceStatementPaidSite.yaml`;
const ROW = 'From a paid website';
const MAX_TOP_TAP_PERCENT = 10;
const BELOW = 'From a cookbook or magazine';
const MAX_SHEET_SWIPES = 16;

const stepsOf = (file: string): readonly unknown[] => {
    const document = parseFlow(file, readFileSync(join(REPO_ROOT, file), 'utf8')).at(-1);

    const steps: readonly unknown[] = Array.isArray(document) ? document : [];

    return steps;
};

const isRowTap = (step: unknown): boolean => isRecord(step) && isRecord(step['tapOn']) && step['tapOn']['text'] === ROW;

const isSubflowCall = (step: unknown): boolean =>
    isRecord(step) &&
    isRecord(step['runFlow']) &&
    String(step['runFlow']['file']).endsWith('scrollSheetRowAboveFooter.yaml');

describe('sourceStatementPaidSite brings the paid-website row into view before tapping it', () => {
    it('calls the subflow, then asserts the row, which moves nothing, then taps it once near the top', () => {
        const all = stepsOf(FILE);
        const tapAt = all.findIndex(isRowTap);
        const callAt = all.slice(0, Math.max(tapAt, 0)).map(isSubflowCall).lastIndexOf(true);
        const call = all[callAt];
        const between = all.slice(callAt + 1, Math.max(tapAt, 0));
        const run = isRecord(call) ? call['runFlow'] : undefined;
        const env = isRecord(run) && isRecord(run['env']) ? run['env'] : {};
        const tap = all[tapAt];
        const point = isRecord(tap) && isRecord(tap['tapOn']) ? tap['tapOn']['point'] : undefined;
        const y = /^\s*\d+%\s*,\s*(\d+)%\s*$/.exec(String(point))?.[1];

        expect(all.filter(isRowTap)).toHaveLength(1);
        expect(callAt, 'the subflow is called before the tap').toBeGreaterThanOrEqual(0);
        expect(env['BELOW']).toBe(BELOW);
        expect(typeof env['FOOTER']).toBe('string');
        expect(between, 'only the assert on the row sits between the call and the tap').toEqual([
            { assertVisible: ROW },
        ]);
        expect(Number(y)).toBeGreaterThan(0);
        expect(Number(y)).toBeLessThanOrEqual(MAX_TOP_TAP_PERCENT);
    });

    it('swipes the sheet body in a capped loop while the row below is not above the footer, settling each time', () => {
        const [loop] = stepsOf(SUBFLOW);
        const repeat = isRecord(loop) && isRecord(loop['repeat']) ? loop['repeat'] : {};
        const condition =
            isRecord(repeat['while']) && isRecord(repeat['while']['notVisible']) ? repeat['while']['notVisible'] : {};
        const commands: readonly unknown[] = Array.isArray(repeat['commands']) ? repeat['commands'] : [];

        expect(typeof repeat['times'], 'times is a number in the file').toBe('number');
        expect(repeat['times']).toBeGreaterThanOrEqual(1);
        expect(repeat['times']).toBeLessThanOrEqual(MAX_SHEET_SWIPES);
        expect(condition['text']).toBe('${BELOW}');
        expect(condition['above']).toMatchObject({ text: '${FOOTER}' });
        expect(commands.filter((c) => isRecord(c) && 'swipe' in c)).toHaveLength(1);
        expect(callsSettleStep(SUBFLOW, commands.at(-1))).toBe(true);
    });

    it('moves nothing after the loop: no swipe follows it', () => {
        const rest = stepsOf(SUBFLOW).slice(1);

        expect(JSON.stringify(rest)).not.toContain('swipe');
    });
});
