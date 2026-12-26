import { describe, expect, it } from 'vitest';

import {
    ALARM_NARROW_BELOW_REM,
    ALARM_NARROW_SHORT_BELOW_REM,
    ALARM_SHORT_BELOW_REM,
    ALARM_TWO_COLUMN_BELOW_REM,
    ALARM_TWO_COLUMN_MIN_WIDTH_PX,
    isAlarmShort,
    isAlarmTwoColumn,
} from '../alarmTwoColumn.js';

describe('isAlarmTwoColumn', () => {
    it('names the two alarm thresholds, in rem', () => {
        expect(ALARM_SHORT_BELOW_REM).toBe(26);
        expect(ALARM_NARROW_SHORT_BELOW_REM).toBe(30);
        expect(ALARM_NARROW_BELOW_REM).toBe(40);
        expect(ALARM_TWO_COLUMN_BELOW_REM).toBe(26);
    });

    it('is true for a phone held sideways at the default text size', () => {
        expect(isAlarmTwoColumn(844, 390, 1)).toBe(true);
        expect(isAlarmTwoColumn(568, 320, 1)).toBe(true);
    });

    it('is false for a desktop or a tablet window at the default text size', () => {
        expect(isAlarmTwoColumn(1280, 800, 1)).toBe(false);
        expect(isAlarmTwoColumn(1024, 768, 1)).toBe(false);
    });

    it('goes true when text growth runs the height out: 1280x800 at 200%', () => {
        expect(isAlarmTwoColumn(1280, 800, 2)).toBe(true);
    });

    it('is false for a window that is not wider than tall, whatever the text size', () => {
        expect(isAlarmTwoColumn(390, 844, 2)).toBe(false);
        expect(isAlarmTwoColumn(600, 600, 2)).toBe(false);
    });

    it('compares strictly below the alarm threshold: 415 is short, 416 is not, at the default text size', () => {
        expect(isAlarmTwoColumn(900, 415, 1)).toBe(true);
        expect(isAlarmTwoColumn(900, 416, 1)).toBe(false);
    });

    it('needs a width of 560: 559 is one column, 560 is two, at a height that is short', () => {
        expect(ALARM_TWO_COLUMN_MIN_WIDTH_PX).toBe(560);
        expect(isAlarmTwoColumn(559, 380, 2)).toBe(false);
        expect(isAlarmTwoColumn(560, 380, 2)).toBe(true);
        expect(isAlarmTwoColumn(400, 380, 2)).toBe(false);
    });
});

describe('isAlarmShort', () => {
    it('is the alarm height rule in either orientation', () => {
        expect(isAlarmShort(320, 568, 2)).toBe(true);
        expect(isAlarmShort(320, 568, 1)).toBe(false);
        expect(isAlarmShort(390, 479, 1)).toBe(true);
        expect(isAlarmShort(390, 480, 1)).toBe(false);
        expect(isAlarmShort(932, 479, 1)).toBe(false);
    });

    // Spec 2.1: from 26rem to 30rem of height, only a window narrower than 40rem is short.
    it.each([
        ['39.5rem wide at 200%, in the band', 1264, 900, 2, true],
        ['40rem wide at 200%, in the band', 1280, 900, 2, false],
        ['a phone held sideways at the default text size', 932, 430, 1, false],
        ['a 1280x450 desktop window at the default text size', 1280, 450, 1, false],
        ['a 390x844 phone at 200%', 390, 844, 2, true],
        ['a wide window below 26rem', 1400, 800, 2, true],
        ['a wide window just under 26rem', 1400, 831, 2, true],
        ['a wide window at 26rem', 1400, 832, 2, false],
    ] as const)('%s', (_name, width, height, fontScale, short) => {
        expect(isAlarmShort(width, height, fontScale)).toBe(short);
    });
});

describe('two columns are always short (D123)', () => {
    it('keeps the two-column threshold at or below the short one', () => {
        expect(ALARM_TWO_COLUMN_BELOW_REM).toBeLessThanOrEqual(ALARM_SHORT_BELOW_REM);
    });

    // 10rem to 32rem in half-rem steps at 200% text, either side of the width floor.
    it.each([559, 560, 1264, 1280, 1400])('never makes two columns in a %i wide window that is not short', (width) => {
        const heights = Array.from({ length: 45 }, (_, step) => (10 + step / 2) * 32);

        expect(heights.filter((h) => isAlarmTwoColumn(width, h, 2) && !isAlarmShort(width, h, 2))).toEqual([]);
        // The sweep is not empty: every width past the floor makes two columns at some height.
        expect(heights.some((h) => isAlarmTwoColumn(width, h, 2))).toBe(width >= ALARM_TWO_COLUMN_MIN_WIDTH_PX);
    });

    it('is short but one column in the band between the two thresholds (an iPad held sideways at 200%)', () => {
        expect(isAlarmShort(1194, 834, 2)).toBe(true);
        expect(isAlarmTwoColumn(1194, 834, 2)).toBe(false);
    });
});
