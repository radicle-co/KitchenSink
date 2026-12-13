import { describe, expect, it } from 'vitest';

import { ALARM_TWO_COLUMN_BELOW_REM, isAlarmTwoColumn } from '../alarmTwoColumn.js';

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
});
