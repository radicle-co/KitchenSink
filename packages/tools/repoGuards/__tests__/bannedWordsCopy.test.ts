// @vitest-environment node
/**
 * Repo-wide guard: **no user-facing string about rights holds a banned word** (003B-FR-064, 016-FR-015f, T015).
 */
import { describe, expect, it } from 'vitest';

import { loadDictionary } from './appCopyDuplicates.js';
import { bannedCopyIn, type BannedCopyBreach } from './bannedWordsCopy.js';

const RECIPES = 'packages/apps/commise/features/recipes/src';

const report = bannedCopyIn({
    editor: await loadDictionary(`${RECIPES}/editor/messages.ts`, 'editorMessages'),
    imports: await loadDictionary(`${RECIPES}/import/messages.ts`, 'importMessages'),
});
const absentGroups = report.absent.length === 0 ? 'none' : report.absent.join(', ');

type Fixture = Readonly<Record<string, unknown>>;

const CLEAN_EDITOR = { en: { source: { rightsLabel: 'From {site}' } } };
const CLEAN_IMPORTS = { en: { choice: { title: 'Choose' } } };

describe('bannedCopyIn (the rule, over fixtures)', () => {
    it('reads the source and choice groups of a clean pair', () => {
        expect(bannedCopyIn({ editor: CLEAN_EDITOR, imports: CLEAN_IMPORTS })).toEqual({
            read: ['en.source.rightsLabel', 'en.choice.title'],
            breaches: [],
            absent: [],
        });
    });

    it('names a watched group that does not exist', () => {
        expect(bannedCopyIn({ editor: CLEAN_EDITOR, imports: { en: {} } }).absent).toEqual(['choice']);
    });

    it.each<{ name: string; editor: Fixture; imports: Fixture; breach: BannedCopyBreach }>([
        {
            name: 'a banned word in the source group',
            editor: { en: { source: { rightsLabel: 'This recipe is legally yours' } } },
            imports: CLEAN_IMPORTS,
            breach: { locale: 'en', key: 'source.rightsLabel', entry: 'legally yours' },
        },
        {
            name: 'a banned word in a choice group that appears later',
            editor: CLEAN_EDITOR,
            imports: { en: { choice: { title: 'We checked this' } } },
            breach: { locale: 'en', key: 'choice.title', entry: 'we checked this' },
        },
        {
            name: 'a banned word in the second locale only',
            editor: { ...CLEAN_EDITOR, fr: { source: { hint: 'Verified' } } },
            imports: CLEAN_IMPORTS,
            breach: { locale: 'fr', key: 'source.hint', entry: 'verified' },
        },
    ])('finds $name', ({ editor, imports, breach }) => {
        expect(bannedCopyIn({ editor, imports }).breaches).toEqual([breach]);
    });

    it.each<{ name: string; editor?: Fixture; imports?: Fixture; error: RegExp }>([
        { name: 'a renamed source group', editor: { en: { origin: { hint: 'x' } } }, error: /en\.source/u },
        { name: 'an empty source group', editor: { en: { source: {} } }, error: /en\.source/u },
        { name: 'an empty choice group', imports: { en: { choice: {} } }, error: /en\.choice/u },
        {
            name: 'a choice group with a leaf that is not a string',
            imports: { en: { choice: { title: 'Choose', count: () => 'one' } } },
            error: /en\.choice/u,
        },
        { name: 'an editor dictionary with no locale', editor: {}, error: /editor dictionary has no locale/u },
        { name: 'an import dictionary with no locale', imports: {}, error: /imports dictionary has no locale/u },
        { name: 'a locale that is not a set', imports: { en: 'x' }, error: /imports\.en/u },
    ])('refuses $name', ({ editor = CLEAN_EDITOR, imports = CLEAN_IMPORTS, error }) => {
        expect(() => bannedCopyIn({ editor, imports })).toThrow(error);
    });
});

describe('the recipe dictionaries', () => {
    it(`hold no banned word (watched groups that do not exist: ${absentGroups})`, () => {
        expect(report.breaches).toEqual([]);
        expect(report.read).toContain('en.source.rightsLabel');
        expect(report.absent).toEqual([]);
        expect(report.read).toContain('en.choice.title');
    });
});
