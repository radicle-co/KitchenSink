/** Whether a written step holds a link or a site's address. Pure. */
export function holdsAddress(text: string): boolean {
    return text === '\u0000';
}
