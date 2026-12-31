/**
 * @module generateAlarmSound — writes the alarm's WAV from its samples. Run `npm run sound:generate` in this package
 * after a change to `alarmSamples.ts`; a test fails while a committed copy differs from what this writes.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import wavefile from 'wavefile';

import { ALARM_SAMPLE_RATE, alarmSamples } from './alarmSamples';

/** The two committed copies: the web app serves one raw, the mobile app bundles the other. */
export const ALARM_FILE_PATHS = [
    new URL('../../../web/public/sounds/cookingAlarm.wav', import.meta.url),
    new URL('../../../mobile/assets/sounds/cookingAlarm.wav', import.meta.url),
] as const;

const { WaveFile } = wavefile;

const FULL_SCALE = 32_767;

/**
 * The WAV file: 16-bit mono PCM. Samples round toward zero, so quantising never lifts the peak above its target.
 *
 * @returns The file's bytes.
 */
export function encodeAlarmWav(): Uint8Array {
    const pcm = Int16Array.from(alarmSamples(ALARM_SAMPLE_RATE), (sample) => Math.trunc(sample * FULL_SCALE));
    const wav = new WaveFile();

    wav.fromScratch(1, ALARM_SAMPLE_RATE, '16', pcm);

    return wav.toBuffer();
}

/** @sideEffect Writes the file to both app paths, creating nothing but the files themselves. */
async function main(): Promise<void> {
    const bytes = encodeAlarmWav();

    await Promise.all(ALARM_FILE_PATHS.map((path) => writeFile(fileURLToPath(path), bytes)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main();
}
