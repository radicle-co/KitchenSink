/**
 * Finds the body of the NEWEST definition of the database function `recipe_held_from_readers` across ordered migrations, and
 * says which of the read rule's five terms it keeps (ADR-0102, ADR-0106). Pure: it reads text it is given.
 *
 * The newest event decides: a later DROP or RENAME of the function leaves no definition, so the answer is `undefined`.
 */
import { withoutSqlCommentsAndLiterals } from './sourceComments.js';

export interface NamedSql {
    readonly name: string;
    readonly text: string;
}

export interface HeldFromReadersBody {
    readonly file: string;
    readonly keeps: Readonly<Record<keyof typeof TERM_WORDS, boolean>>;
}

const HELD = 'recipe_held_from_readers';
// ADR-0109: the from-person term may be reached through this wrapper, which must then keep the call itself.
const WRAPPER = 'recipe_from_person_unpermitted';

/** The CREATE, DROP and RENAME of one function, its name optionally `public.`-qualified and optionally quoted. */
function patternsFor(functionName: string): ReadonlyArray<readonly [RegExp, 'create' | 'remove']> {
    const name = String.raw`(?:(?:"public"|public)\s*\.\s*)?"?${functionName}"?`;

    return [
        [new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+${name}\s*\(`, 'gi'), 'create'],
        [new RegExp(String.raw`drop\s+function\s+(?:if\s+exists\s+)?${name}\b`, 'gi'), 'remove'],
        [new RegExp(String.raw`alter\s+function\s+${name}\s*\([^)]*\)\s+rename\b`, 'gi'), 'remove'],
    ];
}

const TAG = /\$[A-Za-z_]*\$/;
// The words each term cannot be written without. Literals are blanked first, so none of them matches on a literal.
const TERM_WORDS = {
    correctionHold: [/\br\.source_correction_hold\b/i],
    cookEvidence: [/\brecipe_has_cook_source_evidence\s*\(/i],
    privateOnlyKey: [/\br\.source_type\s*\|\|/i, /\bcoalesce\s*\(\s*r\.source_kind\b/i, /\bprivate_only_keys\b/i],
    fromPerson: [/\brecipe_is_from_person\s*\(/i],
    wordingHold: [/\br\.wording_hold\b/i],
} as const;

interface Event {
    readonly kind: 'create' | 'remove';
    readonly index: number;
    readonly file: string;
    readonly code: string;
}

function eventsOf({ name, text }: NamedSql, functionName: string): Event[] {
    const code = withoutSqlCommentsAndLiterals(text);
    const found: Event[] = [];

    for (const [pattern, kind] of patternsFor(functionName)) {
        for (const match of code.matchAll(pattern)) {
            found.push({ kind, index: match.index, file: name, code });
        }
    }

    return found.sort((a, b) => a.index - b.index);
}

/** The text between the first dollar tag after `from` and the next occurrence of the same tag. */
function dollarBodyAfter(code: string, from: number): string {
    const rest = code.slice(from);
    const open = TAG.exec(rest);

    if (open === null) {
        return '';
    }

    const start = open.index + open[0].length;
    const end = rest.indexOf(open[0], start);

    return end === -1 ? rest.slice(start) : rest.slice(start, end);
}

/** The newest definition of one function, or `undefined` when the newest event is not a CREATE or there is none. */
function newestBodyOf(files: readonly NamedSql[], functionName: string): { file: string; body: string } | undefined {
    const events = [...files]
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((file) => eventsOf(file, functionName));
    const last = events.at(-1);

    if (last === undefined || last.kind !== 'create') {
        return undefined;
    }

    return { file: last.file, body: dollarBodyAfter(last.code, last.index) };
}

/**
 * @param files - Every migration's name and text, in any order.
 * @returns The newest definition's file and which terms its body keeps, or `undefined` when the newest event is not a CREATE
 *   or there is none.
 */
export function newestHeldFromReadersBody(files: readonly NamedSql[]): HeldFromReadersBody | undefined {
    const held = newestBodyOf(files, HELD);

    if (held === undefined) {
        return undefined;
    }

    const kept = (words: readonly RegExp[], body = held.body): boolean => words.every((word) => word.test(body));
    const throughWrapper =
        new RegExp(String.raw`\b${WRAPPER}\s*\(`, 'i').test(held.body) &&
        kept(TERM_WORDS.fromPerson, newestBodyOf(files, WRAPPER)?.body ?? '');

    return {
        file: held.file,
        keeps: {
            correctionHold: kept(TERM_WORDS.correctionHold),
            cookEvidence: kept(TERM_WORDS.cookEvidence),
            privateOnlyKey: kept(TERM_WORDS.privateOnlyKey),
            fromPerson: kept(TERM_WORDS.fromPerson) || throughWrapper,
            wordingHold: kept(TERM_WORDS.wordingHold),
        },
    };
}
