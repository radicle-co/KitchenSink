/**
 * `sourceStatementPaidSite.yaml` brings the "From a paid website" row into the sheet's viewport before it taps it, through
 * the shared subflow `common/scrollSheetRowAboveFooter.yaml`.
 *
 * At the largest text the sheet body is a scroll area (about y 123 to 515) over a pinned footer, and the row starts at
 * y 800 (`readings/ku20/radio`). Maestro's iOS tree lists it anyway, so `assertVisible` passes and a centre tap lands
 * on nothing: no radio is checked and the flow fails at `radio button, checked`. The subflow swipes the sheet body
 * while the row is not above the footer's first line (zero swipes when it already is, so it is safe at default text
 * and on Android), with a small cap that fails loudly, then lifts once more: the stop leaves the row's top anywhere
 * from 0 to one swipe above the footer's top (565), and a tap near the top lands in the viewport only above 515.
 *
 * Mutation: cap 0, cap over the maximum, `times` as an expression, no lift, no settle, a centre tap or a tap point
 * over 10% each turn a case red.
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
const MAX_SHEET_SWIPES = 8;

const stepsOf = (file: string): readonly unknown[] => {
    const document = parseFlow(file, readFileSync(join(REPO_ROOT, file), 'utf8')).at(-1);

    return Array.isArray(document) ? (document as unknown[]) : [];
};

const isRowTap = (step: unknown): boolean => isRecord(step) && isRecord(step['tapOn']) && step['tapOn']['text'] === ROW;

describe('sourceStatementPaidSite brings the paid-website row into view before tapping it', () => {
    it('calls the subflow with the row and the footer text, straight before its one top tap', () => {
        const all = stepsOf(FILE);
        const tapAt = all.findIndex(isRowTap);
        const call = all[tapAt - 1];
        const run = isRecord(call) ? call['runFlow'] : undefined;
        const env = isRecord(run) && isRecord(run['env']) ? run['env'] : {};
        const tap = all[tapAt] as { tapOn: Record<string, unknown> };
        const y = /^\s*\d+%\s*,\s*(\d+)%\s*$/.exec(String(tap.tapOn['point']))?.[1];

        expect(all.filter(isRowTap)).toHaveLength(1);
        expect(isRecord(run) && String(run['file']).endsWith('scrollSheetRowAboveFooter.yaml')).toBe(true);
        expect(env['TARGET']).toBe(ROW);
        expect(typeof env['FOOTER']).toBe('string');
        expect(Number(y)).toBeGreaterThan(0);
        expect(Number(y)).toBeLessThanOrEqual(MAX_TOP_TAP_PERCENT);
    });

    it('swipes the sheet body in a capped loop while the row is not above the footer, settling after each swipe', () => {
        const [loop] = stepsOf(SUBFLOW);
        const repeat = isRecord(loop) && isRecord(loop['repeat']) ? loop['repeat'] : {};
        const condition =
            isRecord(repeat['while']) && isRecord(repeat['while']['notVisible']) ? repeat['while']['notVisible'] : {};
        const commands = Array.isArray(repeat['commands']) ? (repeat['commands'] as unknown[]) : [];

        expect(typeof repeat['times'], 'times is a number in the file').toBe('number');
        expect(repeat['times']).toBeGreaterThanOrEqual(1);
        expect(repeat['times']).toBeLessThanOrEqual(MAX_SHEET_SWIPES);
        expect(condition['text']).toBe('${TARGET}');
        expect(condition['above']).toMatchObject({ text: '${FOOTER}' });
        expect(commands.filter((c) => isRecord(c) && 'swipe' in c)).toHaveLength(1);
        expect(callsSettleStep(SUBFLOW, commands.at(-1))).toBe(true);
    });

    it('lifts once after the loop, then settles', () => {
        const rest = stepsOf(SUBFLOW).slice(1);
        const liftAt = rest.findIndex((c) => isRecord(c) && 'swipe' in c);

        expect(rest.filter((c) => isRecord(c) && 'swipe' in c)).toHaveLength(1);
        expect(callsSettleStep(SUBFLOW, rest[liftAt + 1])).toBe(true);
    });
});
