/**
 * The one rule for which steps of a recipe count.
 *
 * @pattern Specification
 */

/**
 * Whether a step's text is something a cook can follow: not empty and not only whitespace, as
 * `String.prototype.trim` defines whitespace (008-FR-033a).
 *
 * The ONE definition of "a step with text". Cooking Mode's counts and step list, the content digest and the choice of
 * source steps all use it, so a step has the same number everywhere.
 *
 * @param text - A step's text.
 * @returns `true` when the step has text. Pure.
 */
export function hasStepText(text: string): boolean {
    return text.trim().length > 0;
}
