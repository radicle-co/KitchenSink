/**
 * @vitest-environment node
 *
 * The alarm's waveform, checked from the samples: the loop length, the peak, the silence at both ends, and the two
 * notes' pitch (the zero-crossing rate of each note's window).
 */
import { describe, expect, it } from 'vitest';

import {
    ALARM_LOOP_SECONDS,
    ALARM_PEAK_DBFS,
    ALARM_SAMPLE_RATE,
    LEADING_SILENCE_SECONDS,
    NOTE_SECONDS,
    alarmSamples,
} from '../alarmSamples';

const samples = alarmSamples(ALARM_SAMPLE_RATE);
const at = (seconds: number): number => Math.round(seconds * ALARM_SAMPLE_RATE);

const peakOf = (from: number, to: number): number => {
    let peak = 0;

    for (let index = from; index < to; index += 1) {
        peak = Math.max(peak, Math.abs(samples[index] ?? 0));
    }

    return peak;
};

/** Frequency of a window, from the count of upward zero crossings. */
const hertzOf = (from: number, to: number): number => {
    let crossings = 0;

    for (let index = from + 1; index < to; index += 1) {
        if ((samples[index - 1] ?? 0) < 0 && (samples[index] ?? 0) >= 0) {
            crossings += 1;
        }
    }

    return crossings / ((to - from) / ALARM_SAMPLE_RATE);
};

describe('alarmSamples', () => {
    it('is exactly one loop long', () => {
        expect(samples).toHaveLength(at(ALARM_LOOP_SECONDS));
        expect(ALARM_LOOP_SECONDS).toBeCloseTo(1.2, 6);
    });

    it('peaks at -1 dBFS, within a tenth of a dB, and never above', () => {
        const peak = peakOf(0, samples.length);
        const dbfs = 20 * Math.log10(peak);

        expect(dbfs).toBeLessThanOrEqual(-1 + 1e-6);
        expect(dbfs).toBeGreaterThan(-1.1);
        expect(ALARM_PEAK_DBFS).toBe(-1);
    });

    it('is silent for the first 150 ms and in the tail', () => {
        expect(LEADING_SILENCE_SECONDS).toBeGreaterThanOrEqual(0.15);
        expect(peakOf(0, at(0.15))).toBe(0);
        expect(peakOf(at(1.1), samples.length)).toBe(0);
    });

    it('plays 880 Hz and then 1175 Hz, with a gap between', () => {
        const first = at(LEADING_SILENCE_SECONDS);
        const second = first + at(NOTE_SECONDS + 0.12);

        expect(hertzOf(first, first + at(0.1))).toBeCloseTo(880, -2);
        expect(hertzOf(second, second + at(0.1))).toBeCloseTo(1175, -2);
        expect(peakOf(first + at(NOTE_SECONDS + 0.01), second - at(0.01))).toBeLessThan(0.01);
    });

    it('decays: the end of a note is quieter than its start', () => {
        const first = at(LEADING_SILENCE_SECONDS);

        expect(peakOf(first + at(0.15), first + at(NOTE_SECONDS))).toBeLessThan(peakOf(first, first + at(0.03)) / 2);
    });
});
