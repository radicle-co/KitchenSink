import { describe, expect, it } from 'vitest';

import {
    ALARM_TWO_COLUMN_BELOW_REM,
    ALARM_TWO_COLUMN_MIN_WIDTH_PX,
    isAlarmShort,
    isAlarmTwoColumn,
} from '../alarmTwoColumn.js';

describe('isAlarmTwoColumn', () => {
    it('names the alarm threshold, in rem', () => {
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
        expect(isAlarmShort(568, 2)).toBe(true);
        expect(isAlarmShort(568, 1)).toBe(false);
        expect(isAlarmShort(415, 1)).toBe(true);
        expect(isAlarmShort(416, 1)).toBe(false);
    });
});
