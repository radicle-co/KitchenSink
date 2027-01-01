// @vitest-environment node
/**
 * Every short label (`docs/CODING_STANDARDS.md` §11.3, rules 3 and 4). A message key that ends `Short` is found in the
 * apps' message files and must be registered below: as a control's short label, with the message that names the control,
 * or as no label at all. A label exists in every locale of its dictionary and its words start the name. A shared
 * Button's label fits the narrowest native window (300 dp at font scale 2), measured in the shipped font. The web floor
 * needs a real layout and is not checked here.
 *
 * It lives beside the Button whose geometry it measures, and reads other packages' message files as DATA, with the
 * parser: `@commise/ui#test` in turbo.json declares them as inputs. A message written as anything but a string literal
 * fails here.
 *
 * @pattern Fitness Function over the message dictionaries of every app
 */
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { buttonWidthAt } from '../../testing/buttonWidth.js';
import { buttonWidth, NATIVE_CHROME } from '../../testing/footerFit.js';
import { grownScale } from '../../text/scaledType.js';
import { nativeTokens } from '../../tokens/native.js';
import { BUTTON_GLYPH_SIZE, BUTTON_LABEL_ROLE } from '../props.js';
import { BUTTON_OUTLINE_WIDTH } from '../surfacePaint.native.js';

const REPO_ROOT = fileURLToPath(new URL('../../../../../../../', import.meta.url));

/** Where the apps keep the words a person reads. turbo.json names the same files. */
const MESSAGE_FILES = ['packages/apps/**/messages.ts', 'packages/apps/**/*Messages.ts'];

/** The narrowest native window, in dp, and the largest text scale (§11.3 rule 3). */
const FLOOR_DP = 300;
const FLOOR_SCALE = 2;

type Entry =
    | {
          /** The dictionary path of the message that names the control. */
          readonly name: string;
          /** Present when the control is a shared Button, whose width is then measured. */
          readonly button?: {
              readonly icon: boolean;
              readonly outlined: boolean;
              /** THE RATCHET: a label wider than the floor today, with its width as a ceiling and the issue that fixes it. */
              readonly tooWide?: { readonly ceiling: number; readonly issue: `#${number}` };
          };
      }
    | { readonly notALabel: string };

/** Keyed `<file>#<dictionary>.<path>`, without the locale. */
const REGISTER: Readonly<Record<string, Entry>> = {
    'packages/apps/commise/features/cooking/src/home/messages.ts#homeResumeMessages.continueShort': {
        name: 'continueA11y',
        button: { icon: true, outlined: false },
    },
    'packages/apps/commise/features/recipes/src/session/messages.ts#endSessionMessages.endShort': {
        name: 'endShortWithTimers.one',
        button: { icon: false, outlined: true },
    },
    'packages/apps/commise/features/recipes/src/session/messages.ts#endSessionMessages.endOnlyShort': {
        name: 'endShortWithTimers.one',
        button: { icon: false, outlined: true },
    },
    'packages/apps/commise/features/cooking/src/page/pageMessages.ts#pageMessages.placeShort': {
        // Filled with figures when drawn, so the template's width says nothing: the cooking header's fit holds it.
        name: 'placeShortName',
    },
    'packages/apps/commise/features/cooking/src/timerSection/timerSectionMessages.ts#timerSectionMessages.start.doneShort':
        { notALabel: 'the done line under a step, a status and not a control' },
    'packages/apps/commise/features/cooking/src/timerSection/timerSectionMessages.ts#timerSectionMessages.start.startedShort':
        { notALabel: 'the started line under a step, a status and not a control' },
    'packages/apps/commise/features/recipes/src/editor/messages.ts#editorMessages.index.photosShort': {
        // A link in the section index, not a Button: its width is the index's to hold.
        name: 'index.sections.photos',
    },
    'packages/apps/commise/features/recipes/src/ingredientMatching/messages.ts#matchLineMessages.keepAsWrittenShort': {
        name: 'keepAsWrittenName',
        // The designer's fallback (#678): this ghost button loses its glyph. Remove `tooWide` when that lands.
        button: { icon: true, outlined: false, tooWide: { ceiling: 313.5, issue: '#678' } },
    },
    'packages/apps/commise/features/recipes/src/messages.ts#recipeMessages.card.ratingShort': {
        notALabel: 'the rating figure on a recipe card',
    },
    'packages/apps/commise/features/recipes/src/messages.ts#recipeMessages.ingredientSearch.tooShort': {
        notALabel: 'a hint under the search field',
    },
};

interface Message {
    /** `<file>#<dictionary>` */
    readonly dictionary: string;
    readonly locale: string;
    /** The dotted path below the locale. */
    readonly path: string;
    /** `undefined` when the value is not a string literal. */
    readonly text: string | undefined;
}

/** Every property below a `const x = { <locale>: { … } }` in a module. Pure. */
function messagesIn(fileName: string, source: string): readonly Message[] {
    const found: Message[] = [];

    const walk = (object: ts.ObjectLiteralExpression, dictionary: string, keys: readonly string[]): void => {
        for (const property of object.properties.filter(ts.isPropertyAssignment)) {
            const below = [...keys, property.name.getText().replace(/^['"]|['"]$/gu, '')];
            const [locale = '', ...rest] = below;
            const value = property.initializer;

            if (rest.length > 0) {
                const text = ts.isStringLiteralLike(value) ? value.text : undefined;

                found.push({ dictionary, locale, path: rest.join('.'), text });
            }

            if (ts.isObjectLiteralExpression(value)) {
                walk(value, dictionary, below);
            }
        }
    };

    const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
            walk(node.initializer, `${fileName}#${node.name.getText()}`, []);
        }

        ts.forEachChild(node, visit);
    };

    visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true));

    return found;
}

const isShortKey = (message: Message): boolean => /[a-z]Short$/u.test(message.path);

const idOf = (message: Message): string => `${message.dictionary}.${message.path}`;

/** Whether the name starts with the label's words, whole (WCAG 2.5.3). Pure. */
function startsName(name: string, label: string): boolean {
    return name.startsWith(label) && !/^[\p{L}\p{N}]/u.test(name.slice(label.length));
}

/** Each registered label that a locale lacks, or whose name it does not start, as `<id> <locale>`. Pure. */
function brokenLabels(messages: readonly Message[], register: Readonly<Record<string, Entry>>): readonly string[] {
    const textOf = (dictionary: string, locale: string, key: string): string | undefined =>
        messages.find((m) => m.dictionary === dictionary && m.locale === locale && m.path === key)?.text;

    return Object.entries(register).flatMap(([id, entry]) => {
        if ('notALabel' in entry) {
            return [];
        }

        const dot = id.indexOf('.', id.indexOf('#'));
        const dictionary = id.slice(0, dot);
        const key = id.slice(dot + 1);
        const locales = new Set(messages.filter((m) => m.dictionary === dictionary).map((m) => m.locale));

        // A dictionary that is gone would otherwise pass with no locale to check.
        if (locales.size === 0) {
            return [id];
        }

        return [...locales]
            .filter((locale) => {
                const label = textOf(dictionary, locale, key);
                const name = textOf(dictionary, locale, entry.name);

                return label === undefined || name === undefined || !startsName(name, label);
            })
            .map((locale) => `${id} ${locale}`);
    });
}

describe('the short label reader', () => {
    const register = { 'f.ts#m.a.goShort': { name: 'a.go' } };
    const broken = (source: string): readonly string[] => brokenLabels(messagesIn('f.ts', source), register);

    it('accepts a label whose words start the name in every locale', () => {
        expect(broken(`const m = { en: { a: { go: 'Go now', goShort: 'Go' } } };`)).toEqual([]);
    });

    it.each([
        ['a locale without the label', `{ en: { a: { go: 'Go', goShort: 'Go' } }, fr: { a: { go: 'Aller' } } }`, 'fr'],
        ['words the name does not start with', `{ en: { a: { go: 'Now go', goShort: 'Go' } } }`, 'en'],
        ['half a word', `{ en: { a: { go: 'Gone', goShort: 'Go' } } }`, 'en'],
        ['a computed label', `{ en: { a: { go: 'Go', goShort: word } } }`, 'en'],
    ])('refuses %s', (_shape, dictionary, locale) => {
        expect(broken(`const m = ${dictionary};`)).toEqual([`f.ts#m.a.goShort ${locale}`]);
    });
});

describe('the Button width a label needs', () => {
    const width = (icon: boolean, outlined: boolean): number => buttonWidthAt('Keep', 2, { icon, outlined });

    it('adds the grown glyph and its gap for an icon', () => {
        const glyph = BUTTON_GLYPH_SIZE * grownScale(BUTTON_LABEL_ROLE, 2);

        expect(width(true, false) - width(false, false)).toBeCloseTo(glyph + nativeTokens.spacing[2], 5);
    });

    it('adds both sides of the outline', () => {
        expect(width(false, true) - width(false, false)).toBeCloseTo(2 * BUTTON_OUTLINE_WIDTH, 5);
    });

    // The footer fit suites measure the same Button: the two must not drift apart.
    it('agrees with the footer fit measure at the default text size', () => {
        expect(buttonWidthAt('Keep', 1, { icon: true, outlined: true })).toBeCloseTo(
            buttonWidth({ label: 'Keep', glyph: true }, 1, NATIVE_CHROME),
            5,
        );
    });

    // Measured in the shipped font: a dropped padding, face or size moves it.
    it('is the measured width of a whole Button', () => {
        expect(width(true, false)).toBeCloseTo(152.3125, 1);
    });
});

describe('the short labels of the apps', () => {
    const files = globSync(MESSAGE_FILES, { cwd: REPO_ROOT, exclude: ['**/node_modules/**'] });
    const messages = files.flatMap((file) => messagesIn(file, readFileSync(path.join(REPO_ROOT, file), 'utf8')));

    it('are all registered, and the register names no key that is gone', () => {
        const found = [...new Set(messages.filter(isShortKey).map(idOf))];
        const registered = Object.keys(REGISTER);
        const byName = (a: string, b: string): number => a.localeCompare(b);

        found.sort(byName);
        registered.sort(byName);

        expect(found).toEqual(registered);
    });

    it('exist in every locale and start the name of their control', () => {
        expect(brokenLabels(messages, REGISTER)).toEqual([]);
    });

    it('fit a Button at 300 dp and font scale 2, or stay within the ceiling the ratchet holds', () => {
        const widths = Object.entries(REGISTER).flatMap(([id, entry]) => {
            if ('notALabel' in entry || entry.button === undefined) {
                return [];
            }

            const { button } = entry;

            return messages
                .filter((message) => idOf(message) === id)
                .map((message) => ({
                    id,
                    locale: message.locale,
                    width: buttonWidthAt(message.text ?? '', FLOOR_SCALE, button),
                    ceiling: button.tooWide?.ceiling,
                }));
        });

        // A vacuous pass would hide the rule.
        expect(widths).not.toEqual([]);
        // A layout value that became a string would make a width NaN, which passes every comparison below.
        expect(widths.filter(({ width }) => !Number.isFinite(width))).toEqual([]);
        // Unlisted and too wide, listed and grown, or listed and now fitting: each fails.
        expect(
            widths.filter(({ width, ceiling }) =>
                ceiling === undefined ? width > FLOOR_DP : width > ceiling || width <= FLOOR_DP,
            ),
        ).toEqual([]);
    });
});
