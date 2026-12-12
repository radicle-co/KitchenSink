/**
 * @vitest-environment node
 *
 * The committed alarm files, read as bytes: both apps hold the one generated file, and it has the loop length, the
 * peak and the silence the alarm depends on.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import wavefile from 'wavefile';
import { describe, expect, it } from 'vitest';

import { ALARM_LOOP_SECONDS, ALARM_SAMPLE_RATE } from '../alarmSamples';
import { ALARM_FILE_PATHS, encodeAlarmWav } from '../generateAlarmSound';

const { WaveFile } = wavefile;
const at = (seconds: number): number => Math.round(seconds * ALARM_SAMPLE_RATE);
const committed = await Promise.all(
    ALARM_FILE_PATHS.map(async (path) => ({ path, bytes: await readFile(fileURLToPath(path)) })),
);

describe('the committed alarm file', () => {
    it('is the same bytes in the web app and the mobile app', () => {
        expect(committed).toHaveLength(2);
        expect(Buffer.compare(committed[0]?.bytes ?? Buffer.alloc(0), committed[1]?.bytes ?? Buffer.alloc(1))).toBe(0);
    });

    it.each(committed)('equals what the generator writes: $path', ({ bytes }) => {
        expect(Buffer.compare(bytes, encodeAlarmWav())).toBe(0);
    });

    it('is 16-bit mono PCM, 1.2 s long, peaking at -1 dBFS or lower and within 0.1 dB of it', () => {
        const wav = new WaveFile(new Uint8Array(committed[0]?.bytes ?? []));
        const header = new DataView(Uint8Array.from(committed[0]?.bytes ?? []).buffer);
        const samples = wav.getSamples(false, Int16Array);
        const peak = samples.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0) / 32768;
        const dbfs = 20 * Math.log10(peak);

        expect([header.getUint16(22, true), header.getUint32(24, true), wav.bitDepth]).toEqual([
            1,
            ALARM_SAMPLE_RATE,
            '16',
        ]);
        expect(samples).toHaveLength(at(ALARM_LOOP_SECONDS));
        expect(dbfs).toBeLessThanOrEqual(-1);
        expect(dbfs).toBeGreaterThan(-1.1);
    });

    it('starts with 150 ms of silence and ends in silence', () => {
        const wav = new WaveFile(new Uint8Array(committed[0]?.bytes ?? []));
        const samples = Array.from(wav.getSamples(false, Int16Array));

        expect(samples.slice(0, at(0.15)).every((sample) => sample === 0)).toBe(true);
        expect(samples.slice(at(1.1)).every((sample) => sample === 0)).toBe(true);
    });
});
