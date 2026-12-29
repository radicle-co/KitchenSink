/**
 * The test-change record's format (`docs/CODING_STANDARDS.md` section 7.1b). Pure: the text of a record file in, its
 * whole entries out, so every guard reads records the same way.
 *
 * @pattern Parser — text to typed records; an entry that is not whole is not a record.
 */

/** Every kind a record may name, in the order the standard lists them. */
export const RECORD_KINDS = [
    'delete',
    'skip',
    'loosen',
    'specialCase',
    'assertionEdit',
    'narrowing',
    'removal',
] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];

/** The `name: value` lines every entry has. */
const FIELDS = ['kind', 'reason', 'coverage', 'reviewer'] as const;
const RECORD_LINE = /^\s*(?:[-*]\s+)?TEST-CHANGE:\s+`?([^\s`]+)`?\s+blob=([0-9a-f]{40}|absent)\b/u;

/** How an entry is written, for a message that asks for one. */
export const RECORD_SHAPE = `\`TEST-CHANGE: <path> blob=<git rev-parse HEAD:path, or absent>\` with ${FIELDS.join(', ')}`;

export interface TestChangeRecord {
    /** The repo path the entry is about. */
    readonly path: string;
    /** The file's blob at the head the entry was written for, or `absent`. */
    readonly blob: string;
    readonly kind: RecordKind;
    readonly reason: string;
    readonly coverage: string;
    readonly reviewer: string;
}

const isKind = (value: string): value is RecordKind => (RECORD_KINDS as readonly string[]).includes(value);

/** Each `name: value` line of one entry, bulleted or not. */
function fieldsOf(lines: readonly string[]): ReadonlyMap<string, string> {
    return new Map(
        lines.map((line) => {
            const [name = '', ...value] = line
                .trim()
                .replace(/^[-*] /u, '')
                .split(':');

            return [name, value.join(':').trim()] as const;
        }),
    );
}

/**
 * The whole entries of one record file. An entry runs to the next entry or heading; one with a missing field or an
 * unknown kind is left out.
 *
 * @param text - The file's text.
 */
export function parseRecordFile(text: string): readonly TestChangeRecord[] {
    const lines = text.split('\n');

    return lines.flatMap((line, at) => {
        const match = RECORD_LINE.exec(line);

        if (match === null) {
            return [];
        }

        const [, path = '', blob = ''] = match;
        const rest = lines.slice(at + 1);
        const end = rest.findIndex((next) => next.startsWith('#') || next.includes('TEST-CHANGE:'));
        const values = fieldsOf(end < 0 ? rest : rest.slice(0, end));
        const [kind = '', reason = '', coverage = '', reviewer = ''] = FIELDS.map((field) => values.get(field) ?? '');

        return isKind(kind) && reason !== '' && coverage !== '' && reviewer !== ''
            ? [{ path, blob, kind, reason, coverage, reviewer }]
            : [];
    });
}
