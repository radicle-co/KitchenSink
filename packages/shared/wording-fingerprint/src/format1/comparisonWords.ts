/**
 * The words of a text, for comparing wording.
 *
 * @param _text - Any string.
 * @returns The words.
 */
export function comparisonWords(_text: string): string[] {
    return [];
}

/**
 * The words of a text joined by one space.
 *
 * @param text - Any string.
 * @returns The form.
 */
export function comparisonForm(text: string): string {
    return comparisonWords(text).join(' ');
}
