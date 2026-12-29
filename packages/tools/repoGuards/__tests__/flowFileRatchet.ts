/**
 * The mechanics of the flow-file check (MPOLICY-R7d): which commands of a Maestro flow name a text nothing holds, a
 * count or date of the flow's own, or a scroll outside the shared step.
 *
 * @pattern Specification — a pure predicate over one parsed flow and a catalogue of known texts
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';

import { commandLists, FLOW_ROOT, isRecord, textOf } from './maestroFlowYaml.js';

/** The app's English copy and the seeded test data: everything a flow may name without typing it. */
const APP_COPY = ['packages/apps/**/messages.ts'];
const SEED = ['packages/tools/e2e-seed/src/*.ts', 'packages/services/recipe-service/src/database/seed.ts'];

const COMMON = `${FLOW_ROOT}/recipes/common/`;
const PLACEHOLDER = /\$\{[^}]*\}|\{\w+\}/gu;
const ANCHORS = ['above', 'below', 'leftOf', 'rightOf', 'containsChild', 'childOf'];
const SELECTING = ['tapOn', 'longPressOn', 'doubleTapOn', 'assertVisible', 'assertNotVisible', 'copyTextFrom'];

interface Entry {
    /** The text with each placeholder removed. */
    readonly literal: string;
    /** The text with a digit in each placeholder, for a flow that writes `\\d+` there. */
    readonly sample: string;
    readonly pattern: RegExp;
}

export interface Catalogue {
    readonly entries: readonly Entry[];
}

export interface FlowCheck {
    /** One line per command that counts against the baseline. */
    readonly counted: readonly string[];
    /** Tap texts that may match two elements. Printed, never counted. */
    readonly suspects: readonly string[];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * A placeholder matches anything. A template with fewer than three letters of its own is left out, because it would
 * match every text. Pure.
 *
 * @throws When no entry is left: a catalogue nobody could read must not pass every flow.
 */
export function catalogueOf(texts: readonly string[]): Catalogue {
    const entries = texts.flatMap((text) => {
        const parts = text.split(PLACEHOLDER);
        const literal = parts.join('');

        if (parts.length > 1 && literal.replace(/\W/gu, '').length < 3) {
            return [];
        }

        return [{ literal, sample: parts.join('1'), pattern: new RegExp(`^${parts.map(escape).join('.*')}$`, 'isu') }];
    });

    if (entries.length === 0) {
        throw new Error('the flow catalogue is empty, so no flow text can be judged');
    }

    return { entries };
}

/** The strings of one TypeScript file; with `onlyEnglish`, those under an `en` key or variable. Pure. */
function stringsOf(source: string, onlyEnglish: boolean): readonly string[] {
    const found: string[] = [];

    const walk = (node: ts.Node, inside: boolean): void => {
        const english =
            inside ||
            ((ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) && node.name.getText() === 'en');

        if (english && ts.isStringLiteralLike(node)) {
            found.push(node.text);
        } else if (english && ts.isTemplateExpression(node)) {
            found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('${}'));
        }

        ts.forEachChild(node, (child) => {
            walk(child, english);
        });
    };

    walk(ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true), !onlyEnglish);

    return found;
}

/**
 * @sideEffect Spawns `git ls-files` and reads the files it lists.
 * @returns The catalogue of the tree at `repo`.
 */
export function loadCatalogue(repo: string): Catalogue {
    const read = (globs: readonly string[], onlyEnglish: boolean): readonly string[] =>
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is the developer's own, from PATH, as in every guard
        execFileSync('git', ['ls-files', '-z', '--', ...globs.map((glob) => `:(glob)${glob}`)], {
            cwd: repo,
            encoding: 'utf8',
        })
            .split('\0')
            .filter((file) => file !== '' && !file.includes('__tests__'))
            .flatMap((file) => stringsOf(readFileSync(join(repo, file), 'utf8'), onlyEnglish));

    return catalogueOf([...read(APP_COPY, true), ...read(SEED, false)]);
}

/** The texts a selector names, its anchors included. Pure. */
function selectorTexts(selector: unknown): readonly string[] {
    const own = textOf(selector);
    const anchored = isRecord(selector) ? ANCHORS.flatMap((anchor) => selectorTexts(selector[anchor])) : [];

    return own === undefined ? anchored : [own, ...anchored];
}

/** The texts one command looks for on screen. Pure. */
function textsOf(command: Record<string, unknown>): readonly string[] {
    const wait = command['extendedWaitUntil'];
    const scroll = command['scrollUntilVisible'];
    const run = command['runFlow'];
    const when = isRecord(run) && isRecord(run['when']) ? run['when'] : {};
    const env = isRecord(run) && isRecord(run['env']) ? run['env'] : {};

    return [
        ...SELECTING.flatMap((key) => selectorTexts(command[key])),
        ...(isRecord(wait) ? [...selectorTexts(wait['visible']), ...selectorTexts(wait['notVisible'])] : []),
        ...(isRecord(scroll) ? selectorTexts(scroll['element']) : []),
        ...selectorTexts(when['visible']),
        ...selectorTexts(when['notVisible']),
        ...selectorTexts(env['TARGET']),
    ];
}

/** What a flow types itself, directly or through a shared step's `env`. Pure. */
function typedBy(command: Record<string, unknown>): readonly string[] {
    const run = command['runFlow'];
    const env = isRecord(run) && isRecord(run['env']) ? run['env'] : {};

    return [command['inputText'], env['TEXT'], env['NAME']].filter((value) => typeof value === 'string');
}

/** A Maestro text is a regular expression that must match the whole element, ignoring case. Pure. */
function asPattern(text: string): RegExp {
    // Java's inline flags, which `RegExp` refuses; the flags below already set both.
    const source = text.replace(/^\(\?[is]+\)/u, '').replace(/\$\{[^}]*\}/gu, '.*');

    try {
        return new RegExp(`^(?:${source})$`, 'isu');
    } catch {
        return new RegExp(`^${escape(source)}$`, 'isu');
    }
}

/** The text a selector spells, with its escapes and wildcards removed. Pure. */
const spelled = (text: string): string =>
    text.replace(/(?:^\(\?[is]+\))|(?:\$\{[^}]*\})|(?:\.[*+]\??)/gu, '').replace(/\\(.)/gu, '$1');

/** Why one text counts, or nothing. Pure. */
function fault(text: string, catalogue: Catalogue, typed: readonly string[]): string | undefined {
    const plain = spelled(text);

    if (plain === '') {
        return undefined;
    }

    const pattern = asPattern(text);

    if (typed.some((value) => pattern.test(value))) {
        return undefined;
    }

    if (/\d/u.test(plain) && !catalogue.entries.some((entry) => entry.literal.includes(plain))) {
        return `a count or date of its own: ${text}`;
    }

    const known = catalogue.entries.some(
        (entry) => entry.pattern.test(plain) || pattern.test(entry.literal) || pattern.test(entry.sample),
    );

    return known ? undefined : `a text the catalogue and the seed do not hold: ${text}`;
}

/** Why a tap text may match two elements, or nothing. Pure. */
function suspicion(text: string, catalogue: Catalogue): string | undefined {
    const pattern = asPattern(text);
    const plain = spelled(text).toLowerCase();
    const matches = catalogue.entries.filter((entry) => pattern.test(entry.literal)).length;

    if (matches > 1) {
        return `SUSPECT '${text}' matches ${String(matches)} catalogue entries`;
    }

    const longer = catalogue.entries.some(
        (entry) => entry.literal.length > plain.length && entry.literal.toLowerCase().startsWith(plain),
    );

    return plain !== '' && longer ? `SUSPECT '${text}' starts another catalogue entry` : undefined;
}

/**
 * @param file - The flow's repo-relative path.
 * @param documents - Its parsed YAML documents.
 * @returns What counts against the baseline, one line per command, and the suspect tap texts. Pure.
 */
export function checkFlow(file: string, documents: readonly unknown[], catalogue: Catalogue): FlowCheck {
    const commands = documents.flatMap((document) => [...commandLists(document)].flat().filter(isRecord));
    const typed = commands.flatMap(typedBy);

    const counted = commands.flatMap((command) => {
        const faults = textsOf(command).flatMap((text) => fault(text, catalogue, typed) ?? []);

        if ('scrollUntilVisible' in command && !file.startsWith(COMMON)) {
            faults.push('a scroll outside the shared step (recipes/common/scrollIntoTapView.yaml)');
        }

        return faults.length > 0 ? [`${file}: ${faults[0]}`] : [];
    });

    const suspects = commands
        .flatMap((command) => selectorTexts(command['tapOn']))
        .flatMap((text) => suspicion(text, catalogue) ?? []);

    return { counted, suspects };
}
