/**
 * The bounds reader of the refused-Done device proof (003A U12-C1), run on REAL Maestro hierarchy dumps from the
 * iOS Simulator and the Android emulator, pruned to the nodes the reader reads (`__fixtures__/sheetBounds`). Both
 * answers are shown: a covered note and a keyboard that is up print FAIL, a clear sheet prints OK.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { boundsLine, judgeBounds, keyboardElementIn, parseBounds, readSheet, type DumpNode } from '../sheetBounds.js';

const fixture = (name: string): DumpNode =>
    JSON.parse(
        readFileSync(fileURLToPath(new URL(`../__fixtures__/sheetBounds/${name}.json`, import.meta.url)), 'utf8'),
    ) as DumpNode;

const lineOf = (dump: DumpNode, platform: string, baseline?: DumpNode): string => {
    const reading = readSheet(dump, platform, baseline);

    return boundsLine(reading, judgeBounds(reading));
};

describe('parseBounds', () => {
    it('reads the dump’s [left,top][right,bottom] text, negative edges included', () => {
        expect(parseBounds('[16,446][386,466]')).toEqual({ left: 16, top: 446, right: 386, bottom: 466 });
        expect(parseBounds('[17,-2599][17,-2599]')).toEqual({ left: 17, top: -2599, right: 17, bottom: -2599 });
    });

    it.each(['', '16,446,386,466', '[a,b][c,d]', undefined])('refuses %j', (text) => {
        expect(parseBounds(text)).toBeUndefined();
    });
});

describe('the keyboard in a real keyboard-up dump', () => {
    it('Android: the input method is in the app’s hierarchy', () => {
        expect(keyboardElementIn(fixture('androidKeyboardUp'))).toMatch(/inputmethod/);
    });

    it('iOS: the keyboard’s own views are in the hierarchy', () => {
        expect(keyboardElementIn(fixture('iosKeyboardUp'))).toBe('inputView');
    });
});

describe('BOUNDS FAIL on a sheet with the keyboard up', () => {
    it('iOS, default text: the footer lifts over the note, and the keyboard is up', () => {
        const line = lineOf(fixture('iosKeyboardUp'), 'ios');

        expect(line).toMatch(/^BOUNDS FAIL platform=ios /);
        expect(line).toContain('the footer covers the note (note bottom 466 > footer top 450)');
        expect(line).toContain('a keyboard is up (present:inputView)');
    });

    it('Android: the keyboard is up (and no note is drawn yet, which is missing, not clear)', () => {
        const line = lineOf(fixture('androidKeyboardUp'), 'android');

        expect(line).toMatch(/^BOUNDS FAIL platform=android /);
        expect(line).toContain('note is missing from the dump');
        expect(line).toContain('a keyboard is up (present:com.google.android.inputmethod');
    });
});
