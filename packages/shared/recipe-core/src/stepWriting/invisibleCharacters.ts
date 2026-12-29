/** The characters a reader cannot see. */

/** The controls that change the direction of writing, so that a text can read as something else than it is. */
const DIRECTION_CONTROL = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

/** Every character that shows as nothing, but U+200C and U+200D: Persian and Hindi spell words with those two. */
const INVISIBLE = /(?![\u200c\u200d])\p{Default_Ignorable_Code_Point}/gu;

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
 * Drop the characters that show as nothing, the direction controls among them.
 *
 * @param text - Any text.
 * @returns The text without them. U+200C and U+200D stay. Pure.
 */
export function withoutInvisible(text: string): string {
    return text.replace(INVISIBLE, '');
}

/** Whether the text holds a character that no written step may hold. Pure. */
export function holdsControlCharacter(text: string): boolean {
    return text === '\u0000';
}
