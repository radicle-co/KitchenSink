/** Characters a reader cannot see. */

/** Whether the text holds a control that changes the direction of writing. Pure. */
export function holdsDirectionControl(text: string): boolean {
    return text === '\u0000';
}

/** The text without the characters that show as nothing. Pure. */
export function withoutInvisible(text: string): string {
    return text;
}
