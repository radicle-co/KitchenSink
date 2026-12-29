/**
 * The pure rule behind `bannedWordsCopy.test.ts`: which strings of the recipe dictionaries about rights hold a banned
 * word (003B-FR-064)?
 *
 * It reads `editor.source` and `importMessages.choice`, in every locale. A watched group that exists and cannot be read
 * is an error, never a skip.
 *
 * @pattern Parser
 */
import { bannedCopyWordsIn } from '@kitchensink/recipe-core/copy/banned-words';

import { copyEntriesOf, isCopyTree } from './appCopyDuplicates.js';
import { isRecord } from './maestroFlowYaml.js';

/** A dictionary as loaded: one set for each locale, not yet checked. */
type Dictionary = Readonly<Record<string, unknown>>;

/** One banned entry found in one string. */
export interface BannedCopyBreach {
    readonly locale: string;
    /** The dotted path of the string within its locale's set. */
    readonly key: string;
    readonly entry: string;
}

/** What the rule read and found. */
export interface BannedCopyReport {
    /** Every path read, as `<locale>.<path>`. */
    readonly read: readonly string[];
    readonly breaches: readonly BannedCopyBreach[];
    /** The watched groups that no locale has. */
    readonly absent: readonly string[];
}

/** One watched group of one locale, flattened. */
interface LocaleGroup {
    readonly locale: string;
    readonly entries: ReturnType<typeof copyEntriesOf>;
}

function localeSetsOf(dictionary: Dictionary, name: string): readonly (readonly [string, Dictionary])[] {
    const sets = Object.entries(dictionary).map(([locale, set]) => {
        if (!isRecord(set)) {
            throw new Error(`${name}.${locale} must be a set of copy`);
        }

        return [locale, set] as const;
    });

    if (sets.length === 0) {
        throw new Error(`the ${name} dictionary has no locale`);
    }

    return sets;
}

function localeGroupOf(locale: string, set: Dictionary, group: string): LocaleGroup {
    const tree = set[group];

    if (!isCopyTree(tree)) {
        throw new Error(`${locale}.${group} must be a tree of strings that is not empty`);
    }

    return { locale, entries: copyEntriesOf(tree, group) };
}

/**
 * The banned words in the watched groups. Pure.
 *
 * @param dictionaries - The editor's and the import's dictionaries, every locale's set.
 * @returns What was read, the breaches, and the watched groups that do not exist.
 * @throws Error when a dictionary has no locale, or a watched group cannot be read.
 */
export function bannedCopyIn({
    editor,
    imports,
}: {
    readonly editor: Dictionary;
    readonly imports: Dictionary;
}): BannedCopyReport {
    const source = localeSetsOf(editor, 'editor').map(([locale, set]) => localeGroupOf(locale, set, 'source'));
    const choice = localeSetsOf(imports, 'imports')
        .filter(([, set]) => Object.hasOwn(set, 'choice'))
        .map(([locale, set]) => localeGroupOf(locale, set, 'choice'));
    const groups = [...source, ...choice];

    return {
        read: groups.flatMap(({ locale, entries }) => entries.map(([key]) => `${locale}.${key}`)),
        breaches: groups.flatMap(({ locale, entries }) =>
            entries.flatMap(([key, text]) => bannedCopyWordsIn(text).map((entry) => ({ locale, key, entry }))),
        ),
        absent: choice.length === 0 ? ['choice'] : [],
    };
}
