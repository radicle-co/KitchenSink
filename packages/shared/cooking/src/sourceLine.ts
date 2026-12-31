import { readDuration } from './duration.js';
import type { OneReading } from './durationReading.js';

/** What a step's stored timer is derived from. */
export interface SourceLineInput {
    /** The step's lines, already trimmed by `splitStepLines`. */
    readonly lines: readonly string[];
    /** The step's stored timer, in seconds. */
    readonly timerSeconds: number | undefined;
    /** The line a future writer stored, or `null` (every offer today). It must agree with the derived line. */
    readonly lineIndex: number | null;
}

/** The line a timer came from, and its one reading. `line` is the very string of `lines[index]`. */
export interface SourceLine {
    readonly index: number;
    readonly line: string;
    readonly reading: OneReading;
}

/**
 * Derives, at ring time, the one line a step's stored timer came from (KTD1, R1b, R1a).
 *
 * Exactly ONE line has a reading of kind `one` whose `seconds` equals the stored length; a range matches on its low end.
 * Zero, or two or more, give `undefined`. A stored line index must equal the derived index, or the answer is `undefined`.
 * The match is on the stored length, never on a timer's current length, so "+ time" keeps the line.
 *
 * @param input - The step's lines, stored timer and stored line index.
 * @returns The source line, or `undefined`. Pure.
 */
export function sourceLineOf(input: SourceLineInput): SourceLine | undefined {
    const matches = input.lines.flatMap((line, index) => {
        const reading = readDuration(line);

        return reading.kind === 'one' && reading.seconds === input.timerSeconds ? [{ index, line, reading }] : [];
    });
    // `at` is typed `T | undefined`, so the guard below is a real one whatever `noUncheckedIndexedAccess` says.
    const only = matches.at(0);

    // An undefined stored length equals no reading's seconds, so it matches no line and ends here.
    if (only === undefined || matches.length > 1 || (input.lineIndex !== null && input.lineIndex !== only.index)) {
        return undefined;
    }

    return only;
}
