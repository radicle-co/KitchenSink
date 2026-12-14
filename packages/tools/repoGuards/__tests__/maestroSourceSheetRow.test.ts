/**
 * `sourceStatementPaidSite.yaml` brings the "From a paid website" row into the sheet's viewport before it taps it.
 *
 * At the largest text the sheet body is a scroll area (about y 123 to 515) over a pinned footer, and the row starts at
 * y 800 (`readings/ku20/radio`). Maestro's iOS tree lists it anyway, so `assertVisible` passes and a centre tap lands
 * on nothing: no radio is checked and the flow fails at `radio button, checked`. So on iOS, while the row is not above
 * the footer text, the flow swipes the sheet body, settles, and taps near the row's TOP (the row is taller than the
 * viewport at that size, so its centre may still be under the footer).
 *
 * Mutation: no swipe, a swipe on Android, no settle, a centre tap, or a tap point over 10% each turn a case red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FLOW_ROOT, REPO_ROOT, callsSettleStep, commandLists, isRecord, parseFlow } from './maestroFlowYaml.js';

const FILE = `${FLOW_ROOT}/recipes/sourceStatementPaidSite.yaml`;
const ROW = 'From a paid website';
const MAX_TOP_TAP_PERCENT = 10;

const steps = (): readonly unknown[] => {
    const document = parseFlow(FILE, readFileSync(join(REPO_ROOT, FILE), 'utf8')).at(-1);

    return Array.isArray(document) ? (document as unknown[]) : [];
};

const isRowTap = (step: unknown): boolean => isRecord(step) && isRecord(step['tapOn']) && step['tapOn']['text'] === ROW;

describe('sourceStatementPaidSite brings the paid-website row into view before tapping it', () => {
    it('taps the row once, near its top', () => {
        const taps = steps().filter(isRowTap);

        expect(taps).toHaveLength(1);

        const tap = taps[0] as { tapOn: Record<string, unknown> };
        const y = /^\s*\d+%\s*,\s*(\d+)%\s*$/.exec(String(tap.tapOn['point']))?.[1];

        expect(Number(y)).toBeGreaterThan(0);
        expect(Number(y)).toBeLessThanOrEqual(MAX_TOP_TAP_PERCENT);
    });

    it('swipes the sheet body on iOS only, while the row is not above the footer, and settles after', () => {
        const all = steps();
        const block = all[all.findIndex(isRowTap) - 1];
        const run = isRecord(block) ? block['runFlow'] : undefined;
        const when = isRecord(run) && isRecord(run['when']) ? run['when'] : {};
        const notVisible = isRecord(when['notVisible']) ? when['notVisible'] : {};
        const commands = isRecord(run) && Array.isArray(run['commands']) ? (run['commands'] as unknown[]) : [];
        const swipeAt = commands.findIndex((command) => isRecord(command) && 'swipe' in command);

        expect(when['platform']).toBe('iOS');
        expect(notVisible['text']).toBe(ROW);
        expect(isRecord(notVisible['above']) || typeof notVisible['above'] === 'string').toBe(true);
        expect(
            [...commandLists(commands)].flatMap((list) => list.filter((c) => isRecord(c) && 'swipe' in c)),
        ).toHaveLength(1);
        expect(swipeAt).toBeGreaterThanOrEqual(0);
        expect(callsSettleStep(FILE, commands[swipeAt + 1])).toBe(true);
    });
});
