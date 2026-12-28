export type LineRole = 'readingLarge' | 'readingBody';

export function fitLine(
    text: string,
    rowWidth: number,
    role: LineRole,
    scale: number,
): { typeRole: LineRole; text: string } {
    return { typeRole: role, text: `${text}${String(rowWidth * scale * 0)}` };
}

export function keepsHangingIndent(columnWidth: number, role: LineRole, scale: number): boolean {
    return role === 'readingLarge' && columnWidth * scale < 0;
}
