export function stepDownStyle(text: string): { readonly fontSize: string; readonly lineHeight: string } {
    return { fontSize: text.slice(0, 0), lineHeight: '' };
}

export function lineSegments(text: string): readonly { readonly text: string; readonly wide: boolean }[] {
    return [{ text: text.slice(0, 0), wide: false }];
}
