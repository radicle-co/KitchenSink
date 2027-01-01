/** The characters a reader cannot see. */

/** The controls that change the direction of writing, so that a text can read as something else than it is. */
const DIRECTION_CONTROL = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

/** Every character that shows as nothing, but U+200C and U+200D: Persian and Hindi spell words with those two. */
const INVISIBLE = /(?![\u200c\u200d])\p{Default_Ignorable_Code_Point}/gu;

/** The Hangul fillers: they show as a blank, not as nothing. */
const BLANK_FILLER = /[\u115f\u1160\u3164\uffa0]/gu;

/** A control but line feed, carriage return and tab; half of a surrogate pair; an interlinear annotation mark. */
const CONTROL_CHARACTER = /(?![\n\r\t])[\p{Cc}\p{Cs}\ufff9-\ufffb]/u;

/**
 * Whether the text holds a control that changes the direction of writing.
 *
 * @param text - Any text.
 * @returns True when it holds one. Pure.
 */
export function holdsDirectionControl(text: string): boolean {
    return DIRECTION_CONTROL.test(text);
}

/**
 * Drop the characters that show as nothing, the direction controls among them. A Hangul filler becomes a space.
 *
 * @param text - Any text.
 * @returns The text without them. U+200C and U+200D stay. Pure.
 */
export function withoutInvisible(text: string): string {
    return text.replace(BLANK_FILLER, ' ').replace(INVISIBLE, '');
}

/**
 * Drop the two joiners, which `withoutInvisible` keeps. For a check that reads between two letters.
 *
 * @param text - Any text.
 * @returns The text without U+200C and U+200D. Pure.
 */
export function withoutJoiners(text: string): string {
    return text.replace(/[\u200c\u200d]/gu, '');
}

/**
 * Whether the text holds a control, half of a character or an annotation mark.
 *
 * @param text - Any text.
 * @returns True when it holds one. A line break and a tab are not one. Pure.
 */
export function holdsControlCharacter(text: string): boolean {
    return CONTROL_CHARACTER.test(text);
}
