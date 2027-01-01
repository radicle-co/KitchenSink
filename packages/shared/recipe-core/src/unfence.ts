/**
 * Strip a markdown fence, if the whole body is one.
 *
 * Whole-body only: a fence somewhere inside prose is prose, and unwrapping it would be the brace-scanning
 * defect wearing different syntax.
 *
 * @param text - The trimmed response text.
 * @returns The fenced contents, or the input unchanged. Pure.
 */
export function unfence(text: string): string {
    const fenced = /^```(?:[A-Za-z0-9_-]*)\n([\s\S]*?)\n?```$/u.exec(text);

    return fenced?.[1]?.trim() ?? text;
}
