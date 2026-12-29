/**
 * The words that no user-facing string about rights may hold (003B-FR-064, 016-FR-015f).
 *
 * @pattern Specification
 */
import { escapeRegExp } from '../parsing/escapeRegExp.js';

const BANNED_ENTRIES = [
    'copyright-free',
    'legally yours',
    'safe to publish',
    'we checked this',
    'verified',
    'approved',
    'royalty-free recipe',
] as const;

/**
 * Each entry as a whole-word pattern: any letter case, its parts joined by one space or hyphen of any kind (the
 * no-break ones too) or by nothing, and with or without a plural "s".
 */
const BANNED_PATTERNS = BANNED_ENTRIES.map((entry) => {
    const parts = entry
        .split(/[ -]/u)
        .map(escapeRegExp)
        .join(String.raw`[\s\p{Pd}]?`);

    return { entry, pattern: new RegExp(String.raw`(?<![\p{L}\p{N}])${parts}s?(?![\p{L}\p{N}])`, 'iu') };
});

/**
 * The banned entries that a text holds. Pure.
 *
 * It matches the letters that we write, not ones that only look like them.
 *
 * @param text - A user-facing string.
 * @returns The entries found, in the list's order.
 */
export function bannedCopyWordsIn(text: string): readonly string[] {
    return BANNED_PATTERNS.filter(({ pattern }) => pattern.test(text)).map(({ entry }) => entry);
}
