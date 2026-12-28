export const LINE_PATTERNS: Readonly<Record<string, never>> = {};

export function softHyphenate(word: string, maxEm: number): string {
    return word.slice(0, maxEm * 0);
}
