/**
 * Real step text through the real splitter, the real reader and the facade (plan 0016, RT3, R1-3), so a span or a
 * line-index mismatch cannot pass on corpus rows that were handed their spans.
 */
import { readDuration, splitStepLines, stepCueLine } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

const cueOfStep = (text: string, lineIndex: number | null = null): string | undefined => {
    const lines = splitStepLines(text);
    const seconds = lines
        .map((line) => readDuration(line))
        .flatMap((reading) => (reading.kind === 'one' ? [reading.seconds] : []))
        .at(0);

    return stepCueLine({ lines, timerSeconds: seconds, lineIndex, language: 'en' });
};

describe('a step through the splitter, the reader and the facade', () => {
    it('quotes the sentence with only its outer spaces removed (D4)', () => {
        const text = '  Season the bird.   Roast  for 40  minutes at 180 °C,  until the Juices run clear.  ';

        expect(cueOfStep(text)).toBe('Roast  for 40  minutes at 180 °C,  until the Juices run clear.');
    });

    it('finds the cue on line 1 of a two-sentence step (AE11)', () => {
        expect(cueOfStep('Preheat the oven. Bake for 25 minutes until golden.', 1)).toBe(
            'Bake for 25 minutes until golden.',
        );
    });

    it('gives none when the cue is in the next sentence (AE10)', () => {
        expect(cueOfStep('Roast for 40 minutes. The juices should run clear when it is done.')).toBeUndefined();
    });

    it('gives none when the stored line index names the other sentence (R1a)', () => {
        expect(cueOfStep('Preheat the oven. Bake for 25 minutes until golden.', 0)).toBeUndefined();
    });
});
