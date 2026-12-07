/**
 * @module scripts/declareComponentKinds — the one-shot codemod that gives every catalogued component leaf its
 * `@componentKind` tag (NOPROPS rev 3 T3k), and renames the layer prose the tag replaces.
 *
 * Pure text transforms plus one planner. The runner that reads the tree and writes the files is
 * `runDeclareComponentKinds.ts`. The codemod is IDEMPOTENT: a leaf that already declares a kind keeps it, so a
 * second run over its own output changes nothing, and it is the conflict-resolution tool for other branches (take
 * main's side of a docblock conflict, then re-run it). It is deleted by the NOPROPS guard PR, when the K1 rule,
 * and not this script, tells an author to add the tag.
 *
 * The leaf's prose is read ONCE here, with the two regexes the generator used before it read tags, because the
 * tags do not exist yet: a leaf's kind after the run equals the layer its own docblock stated before it. A silent
 * leaf stays silent. A leaf whose docblock names BOTH layers is never guessed; it needs a verdict in
 * {@link HAND_RESOLVED}.
 */
import ts from 'typescript';

import { leafKey } from '../src/findings.js';
import type { ComponentKind, ComponentImplementation } from '../src/model.js';

/** Words a docblock uses for the orchestration half of the split. A copy of the reader the generator dropped. */
const ORCHESTRATION_WORDS = /\borchestrat(?:ion|ional|ing|es|or)\b/iu;

/** Words a docblock uses for the render half. */
const PRESENTATIONAL_WORDS = /\bpresentational\b/iu;

/**
 * The verdicts for the leaves whose docblock names both layers, keyed `<sourcePath>#<Name>`. Each is decided by
 * reading the component, and reviewed by staff-architect; none is read from the prose.
 */
export const HAND_RESOLVED: Readonly<Record<string, ComponentKind>> = {
    'packages/apps/commise/ui/src/backIntercept/BackInterceptProvider.native.tsx#BackInterceptProvider':
        'orchestration',
    'packages/apps/commise/features/recipes/src/collections/CollectionPickerToggleRow.tsx#CollectionPickerToggleRow':
        'orchestration',
    'packages/apps/commise/features/recipes/src/form/ShortlistPanel.tsx#ShortlistPanel': 'orchestration',
    // Its docblock names both layers, and its body nests `RatingSection`, one of ours that takes children, with
    // element children, so it is orchestration (staff ruling, review round 2).
    'packages/apps/commise/features/recipes/src/rating/RecipeRatingDisplay.tsx#RecipeRatingDisplay': 'orchestration',
    'packages/apps/commise/web/src/components/app/RouteErrorBoundary.tsx#RouteErrorBoundary': 'orchestration',
    'packages/apps/commise/web/src/components/recipes/RecipePhotoUploaderContainer.tsx#RecipePhotoUploaderContainer':
        'orchestration',
    'packages/apps/commise/web/src/components/recipes/RecipeReadError.tsx#RecipeReadError': 'orchestration',
    'packages/apps/commise/mobile/src/navigation/AppTabBar.tsx#AppTabBar': 'orchestration',
    'packages/apps/commise/mobile/src/navigation/TabsNavigator.tsx#TabsNavigator': 'orchestration',
};

/** What one leaf is to be tagged with. */
export interface KindDeclaration {
    readonly sourcePath: string;
    readonly name: string;
    readonly kind: ComponentKind;
}

/**
 * The kind a leaf's docblock states, read from prose.
 *
 * @param leaf - One catalogued leaf.
 * @returns The kind its prose states, `null` when it states none, or `'both'` when it names both layers.
 */
export function proseKindOf(
    leaf: Pick<ComponentImplementation, 'moduleDoc' | 'description'>,
): ComponentKind | 'both' | null {
    const documentation = `${leaf.moduleDoc}\n${leaf.description}`;
    const presentational = PRESENTATIONAL_WORDS.test(documentation);
    const orchestration = ORCHESTRATION_WORDS.test(documentation);

    if (presentational && orchestration) {
        return 'both';
    }

    if (orchestration) {
        return 'orchestration';
    }

    return presentational ? 'render' : null;
}

/**
 * Which tag each undeclared leaf gets.
 *
 * @param leaves - Every catalogued leaf.
 * @param resolved - The hand verdicts for the leaves naming both layers.
 * @returns One declaration per leaf that needs a tag; a leaf that declares a kind, and a silent leaf, have none.
 * @throws {Error} Listing every leaf that names both layers and has no hand verdict, so a guess is never written.
 */
export function planKindDeclarations(
    leaves: readonly ComponentImplementation[],
    resolved: Readonly<Partial<Record<string, ComponentKind>>> = HAND_RESOLVED,
): readonly KindDeclaration[] {
    const plan: KindDeclaration[] = [];
    const unresolved: string[] = [];

    for (const leaf of leaves) {
        if (leaf.kind !== null) {
            continue;
        }

        const prose = proseKindOf(leaf);
        const verdict = resolved[leafKey(leaf)];

        if (prose === 'both' && verdict === undefined) {
            unresolved.push(leafKey(leaf));
            continue;
        }

        const kind = verdict ?? (prose === 'both' ? null : prose);

        if (kind !== null) {
            plan.push({ sourcePath: leaf.sourcePath, name: leaf.name, kind });
        }
    }

    if (unresolved.length > 0) {
        throw new Error(
            `these leaves name both layers; add a hand verdict to HAND_RESOLVED:\n${unresolved.join('\n')}`,
        );
    }

    return plan;
}

/** The statement a name's JSDoc attaches to: its function, or the variable statement holding it. */
function docHostOf(source: ts.SourceFile, name: string): ts.Statement | undefined {
    return source.statements.find((statement) => {
        if (ts.isFunctionDeclaration(statement)) {
            return statement.name?.text === name;
        }

        return (
            ts.isVariableStatement(statement) &&
            statement.declarationList.declarations.some(
                (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name,
            )
        );
    });
}

/**
 * Add `@componentKind <kind>` as the last tag of the JSDoc directly above a component, making the block when the
 * component has none.
 *
 * @param text - The file's text.
 * @param declarations - The tags to write, all for this file.
 * @returns The new file text.
 * @throws {Error} When a named component's declaration cannot be found at the top level of the file.
 */
export function declareKindsIn(text: string, declarations: readonly Pick<KindDeclaration, 'name' | 'kind'>[]): string {
    const source = ts.createSourceFile('file.tsx', text, ts.ScriptTarget.Latest, true);
    const edits = declarations.map(({ name, kind }) => {
        const host = docHostOf(source, name);

        if (host === undefined) {
            throw new Error(`no top-level declaration named ${name}`);
        }

        const start = host.getStart(source);
        const block = (ts.getLeadingCommentRanges(text, host.getFullStart()) ?? [])
            .filter((range) => text.startsWith('/**', range.pos))
            .at(-1);
        const tag = `@componentKind ${kind}`;

        if (block === undefined) {
            return { pos: start, end: start, insert: `/**\n * ${tag}\n */\n` };
        }

        const raw = text.slice(block.pos, block.end);
        const body = trimBlanksEnd(stripCloser(raw.replace(/^\/\*\*/u, '').replace(/^[ \t]+/u, '')));
        const lines = body
            .split('\n')
            .map((line) => trimBlanksEnd(line.replace(/^[ \t]*\* ?/u, '')))
            .filter((line, index, all) => !(index === 0 && line === '') && !(index === all.length - 1 && line === ''));

        while (lines.at(-1) === '') {
            lines.pop();
        }

        const hasTag = lines.some((line) => /^@\w/u.test(line));
        const rebuilt = ['/**', ...lines.map((line) => (line === '' ? ' *' : ` * ${line}`))];

        if (!hasTag && lines.length > 0) {
            rebuilt.push(' *');
        }

        rebuilt.push(` * ${tag}`, ' */');

        return { pos: block.pos, end: block.end, insert: rebuilt.join('\n') };
    });

    const byPositionDescending = [...edits];

    byPositionDescending.sort((left, right) => right.pos - left.pos);

    return byPositionDescending.reduce(
        (current, edit) => current.slice(0, edit.pos) + edit.insert + current.slice(edit.end),
        text,
    );
}

/** A sentence that only restates the layer; the tag carries it, so it goes (the closed list of rev 3 T3k). */
const LAYER_RESTATEMENT = /(?:`props → JSX`|props → JSX|props to JSX|props in, markup out)\.(?=\s|$)/u;

/** `Presentational:` or `Orchestration:` opening a sentence, with its colon. */
const LEAD_TOKEN = /(^|[.!?]\s+|\/\*\*\s*|\n[ \t]*\*[ \t]+|\/\/[ \t]*)(?:Presentational|Orchestration):/gu;

/** The ranges of every comment in a file, found through the compiler so a string or JSX text is never read as one. */
function commentRangesOf(source: ts.SourceFile): readonly ts.CommentRange[] {
    const text = source.getFullText();
    const found = new Map<number, ts.CommentRange>();

    const collect = (ranges: readonly ts.CommentRange[] | undefined): void => {
        for (const range of ranges ?? []) {
            found.set(range.pos, range);
        }
    };

    const visit = (node: ts.Node): void => {
        collect(ts.getLeadingCommentRanges(text, node.getFullStart()));
        collect(ts.getTrailingCommentRanges(text, node.getEnd()));
        ts.forEachChild(node, visit);
    };

    visit(source);
    collect(ts.getLeadingCommentRanges(text, source.endOfFileToken.getFullStart()));

    return [...found.values()].sort((left, right) => left.pos - right.pos);
}

/** The text without its closing run of `*` and the `/`; unchanged when it does not end that way. */
function stripCloser(text: string): string {
    let end = text.length - 1;

    while (end > 0 && text[end - 1] === '*') {
        end -= 1;
    }

    return text.endsWith('*/') ? text.slice(0, end) : text;
}

/** The text without its trailing spaces and tabs. A loop, because an end-anchored `[ \t]+$` backtracks. */
function trimBlanksEnd(text: string): string {
    let end = text.length;

    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) {
        end -= 1;
    }

    return text.slice(0, end);
}

/** Where the `\n` opening a final line that holds only ` *` sits in the text, or -1 when the text ends otherwise. */
function blankStarLineStart(text: string): number {
    const trimmed = trimBlanksEnd(text);

    if (!trimmed.endsWith('*')) {
        return -1;
    }

    const before = trimBlanksEnd(trimmed.slice(0, -1));

    return before.endsWith('\n') ? before.length - 1 : -1;
}

/** Capitalise the first letter of a remainder that was a sentence start. */
function capitalised(remainder: string): string {
    return remainder.replace(/^[a-z]/u, (letter) => letter.toUpperCase());
}

/**
 * Rewrite the layer prose of ONE comment: remove a lead `Presentational:` / `Orchestration:` token (and the
 * restating sentence after it), then read every other kind-sense "presentational" as "render".
 *
 * @param comment - One comment, delimiters included.
 * @returns The rewritten comment.
 */
export function rewriteLayerProse(comment: string): string {
    const stripped = comment.replace(LEAD_TOKEN, (_match, lead: string) => `${lead}\u0000`);
    const parts = stripped.split('\u0000');
    let result = parts[0] ?? '';

    for (const afterToken of parts.slice(1)) {
        const part = afterToken.replace(/^[ \t]+/u, '');
        const rest =
            LAYER_RESTATEMENT.exec(part)?.index === 0
                ? part.replace(LAYER_RESTATEMENT, '').replace(/^[ \t]+/u, '')
                : part;
        const openingNewline = blankStarLineStart(result);
        const lineEmpty = /^[ \t]*\n/u.test(rest) && openingNewline >= 0;

        if (lineEmpty) {
            // The line held only the token, so the whole line goes, with the newline that opened it.
            result = result.slice(0, openingNewline) + rest;
        } else if (/^[ \t]*\n/u.test(rest)) {
            // The token ended its line mid-sentence: the sentence goes on at the start of the next line.
            result =
                trimBlanksEnd(result) +
                rest.replace(
                    /^[ \t]*(\n[ \t]*\*[ \t]*)([a-z])/u,
                    (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`,
                );
        } else if (/^(?:[ \t]*\*\/|$)/u.test(rest)) {
            const trimmed = trimBlanksEnd(result);

            result = (trimmed === result ? result : `${trimmed} `) + rest;
        } else {
            result += capitalised(rest);
        }
    }

    return result
        .replace(/^([ \t]*\*[ \t]*)\n(?=[ \t]*\*[ \t]*\n)/gmu, '')
        .replace(/\n[ \t]*\*[ \t]*\n([ \t]*\*\/)$/u, '\n$1')
        .replace(/\bPRESENTATIONAL\b/gu, 'RENDER')
        .replace(/\bPresentational\b/gu, 'Render')
        .replace(/\bpresentational\b/gu, 'render');
}

/**
 * Apply {@link rewriteLayerProse} to every comment of a file, and to nothing else.
 *
 * @param text - The file's text.
 * @returns The new text, byte-equal to the input when no comment names the layer.
 */
export function cleanLayerProse(text: string): string {
    const source = ts.createSourceFile('file.tsx', text, ts.ScriptTarget.Latest, true);
    let out = text;

    for (const range of [...commentRangesOf(source)].reverse()) {
        const comment = text.slice(range.pos, range.end);
        const rewritten = /presentational|(?:Orchestration):/iu.test(comment) ? rewriteLayerProse(comment) : comment;

        out = out.slice(0, range.pos) + rewritten + out.slice(range.end);
    }

    return out;
}
