/**
 * @module alarmSamples — the alarm's waveform: a two-note rising chime in a 1.2 s loop. A pure function of the sample
 * rate, so a test reads the numbers and the generator writes the same ones to disk.
 *
 * The loop begins with silence so the web element's unmuted prime (`play` then `pause`) is inaudible, and it ends in
 * silence so the loop joins without a click.
 */

/** Samples per second of the committed file. */
export const ALARM_SAMPLE_RATE = 44_100;
/** The loop's length. */
export const ALARM_LOOP_SECONDS = 1.2;
/** Silence before the first note. At least 150 ms, so the web prime plays only silence. */
export const LEADING_SILENCE_SECONDS = 0.15;
/** The length of each note. */
export const NOTE_SECONDS = 0.18;
/** Silence between the two notes. */
export const NOTE_GAP_SECONDS = 0.12;
/** The loudest sample, in dB below full scale. */
export const ALARM_PEAK_DBFS = -1;
/** The notes, in the order they sound. */
export const NOTE_HERTZ = [880, 1175] as const;

const ATTACK_SECONDS = 0.005;
/** Seven time constants over a note: it has decayed to under 0.1 % by its end. */
const DECAY_SECONDS = NOTE_SECONDS / 7;

/** A note's gain at `seconds` into it: a linear attack, then an exponential decay. */
function envelope(seconds: number): number {
    return Math.min(seconds / ATTACK_SECONDS, 1) * Math.exp(-seconds / DECAY_SECONDS);
}

/**
 * The loop's samples.
 *
 * @param sampleRate - Samples per second.
 * @returns Mono samples in -1..1, the loudest at `ALARM_PEAK_DBFS`.
 */
export function alarmSamples(sampleRate: number): Float32Array {
    const samples = new Float32Array(Math.round(ALARM_LOOP_SECONDS * sampleRate));

    NOTE_HERTZ.forEach((hertz, noteIndex) => {
        const start = Math.round(
            (LEADING_SILENCE_SECONDS + noteIndex * (NOTE_SECONDS + NOTE_GAP_SECONDS)) * sampleRate,
        );
        const length = Math.round(NOTE_SECONDS * sampleRate);

        for (let offset = 0; offset < length; offset += 1) {
            const seconds = offset / sampleRate;

            samples[start + offset] = envelope(seconds) * Math.sin(2 * Math.PI * hertz * seconds);
        }
    });

    const peak = samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0);
    const gain = 10 ** (ALARM_PEAK_DBFS / 20) / peak;

    return samples.map((sample) => sample * gain);
}
