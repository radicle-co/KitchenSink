/** The classes of characters that the readers of a step share, each as a pattern. */

/**
 * The scripts that write no space between words, as the inside of a character class. A letter or a mark of one of them
 * may touch a name or a minus sign.
 */
export const NO_SPACE_SCRIPTS = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar']
    .map((script) => String.raw`\p{Script_Extensions=${script}}`)
    .join('');

/** A letter or mark of a script with spaces. */
export const SPACED_LETTER_OR_MARK = String.raw`(?![${NO_SPACE_SCRIPTS}])[\p{L}\p{M}]`;

/** A word of letters and marks of the scripts without spaces. */
export const NO_SPACE_WORD = String.raw`(?:(?=[${NO_SPACE_SCRIPTS}])[\p{L}\p{M}])+`;

/** A space that is no line break. */
export const LINE_SPACE = String.raw`[^\S\r\n\u2028\u2029]`;
