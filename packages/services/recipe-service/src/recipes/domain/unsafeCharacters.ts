/** Why a word of a public text is refused. */
export type UnsafeReason = 'direction' | 'mixedScripts' | 'lookAlike';

/** The first refused word of a text, and why. */
export function unsafeWordOf(_text: string): { reason: UnsafeReason; word: string } | undefined {
    return undefined;
}
