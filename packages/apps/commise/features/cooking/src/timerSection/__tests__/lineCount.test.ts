import { labelWidth } from '@commise/ui/label-fit';
import { describe, expect, it } from 'vitest';

import { lineCount } from '../lineCount.js';

const HAIR = 0.01;

describe('lineCount', () => {
    it.each(['interRegular', 'interSemibold', 'manropeSemibold'] as const)(
        'gives words one line in %s exactly when the whole line fits, with its one reserve',
        (face) => {
            const width = labelWidth('Roast the chicken', face, 32);

            expect(lineCount('Roast the chicken', face, 32, width + HAIR)).toBe(1);
            expect(lineCount('Roast the chicken', face, 32, width - HAIR)).toBe(2);
        },
    );

    it('moves a whole word down, and so takes more lines than its letters need', () => {
        const width = labelWidth('word', 'interRegular', 16) * 1.9;

        expect(lineCount('word word word', 'interRegular', 16, width)).toBe(3);
    });
});

describe('lineCount with a word wider than the room', () => {
    it('lets the next word use what is left of its last line', () => {
        const width = labelWidth('Caramelised', 'interRegular', 16) / 1.5;

        expect(lineCount('Caramelised a', 'interRegular', 16, width)).toBe(2);
    });
});
