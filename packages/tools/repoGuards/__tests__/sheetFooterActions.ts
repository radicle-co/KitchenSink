/**
 * Finds every BUTTON ROW in a sheet or dialog: a JSX element whose children are two or more buttons and nothing else.
 * `DialogActions` owns how the footer of a sheet or dialog lays out (stacked below a measured width, one end-aligned
 * row from it), so a row built by hand beside it is a copy of that rule and drifts. See `sheetFooterActions.test.ts`
 * for the shapes counted and the shapes that are not.
 *
 * Read from the parsed module, so a commented-out row is trivia and never a node. Every name is identified by its
 * import binding, so a renamed import still counts.
 *
 * - Scope: a file that imports a value from an overlay module ({@link OVERLAY_MODULES}).
 * - An ACTION builds a button: a `Button` from `@commise/ui/button`; an element whose `className` calls
 *   `buttonSurfaceClass` or `dialogActionSlotClass`; a Radix `X.Close`, `X.Cancel` or `X.Action` where `X` is bound
 *   from a Radix dialog module; a `Pressable` from `react-native` with `accessibilityRole="button"`.
 * - A BUTTON ROW is an element other than `DialogActions` whose children, once whitespace, empty expression containers
 *   (a JSX comment), `null` and `false` are dropped, number two or more and are ALL actions. Children are read through
 *   expression containers, `&&`, ternaries and fragments, never into a component outside the layout list. A child is
 *   an action, or a layout wrapper whose own content reduces to exactly one action: an intrinsic element, `View` from
 *   `react-native`, or `Stack`, `XStack` and `YStack` from `tamagui` or `@commise/ui`.
 *
 * Named limits, each pinned by a passing fixture: JSX held in a local `const` and placed later, and a row built by
 * `.map`, are not read through; and an element that mixes buttons with other content (text, fields) is not a row, so a
 * footer built that way passes.
 *
 * @pattern Specification — one predicate over a parsed module, shared by the guard test and its fixture table
 */
import ts from 'typescript';

import { lineOf, parseModule } from './appSources.js';
import { isReactNative, localsOf, valueBindingsOf, type ModuleBindings } from './moduleBindings.js';

/** One button row: the line its element starts on (1-based) and its opening tag. */
export interface FooterRow {
    readonly line: number;
    readonly text: string;
}

/** The modules whose import puts a file in scope: the design system's overlays and the two Radix dialogs. */
export const OVERLAY_MODULES: readonly string[] = [
    '@commise/ui/sheet',
    '@commise/ui/full-screen-sheet',
    '@commise/ui/modal',
    '@commise/ui/dialog-frame',
    '@radix-ui/react-dialog',
    '@radix-ui/react-alert-dialog',
];

const RADIX_MODULES: readonly string[] = ['@radix-ui/react-dialog', '@radix-ui/react-alert-dialog'];

const RADIX_ACTIONS: ReadonlySet<string> = new Set(['Close', 'Cancel', 'Action']);

const STACKS = ['Stack', 'XStack', 'YStack'] as const;

const CLASS_RECIPES = ['buttonSurfaceClass', 'dialogActionSlotClass'] as const;

const isOverlay = (specifier: string): boolean => OVERLAY_MODULES.includes(specifier);

const isRadix = (specifier: string): boolean => RADIX_MODULES.includes(specifier);

const isButtonModule = (specifier: string): boolean => specifier === '@commise/ui/button';

/** The design system's package root and the two leaves that export a class recipe. */
const isUiModule = (specifier: string): boolean => /^@commise\/ui(?:\/button|\/dialog-actions)?$/u.test(specifier);

const isStackModule = (specifier: string): boolean => specifier === 'tamagui' || specifier === '@commise/ui';

const isDialogActionsModule = (specifier: string): boolean => specifier === '@commise/ui/dialog-actions';

type Kind = 'action' | 'other' | 'skip';

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

const unwrap = (expression: ts.Expression): ts.Expression =>
    ts.isParenthesizedExpression(expression) ? unwrap(expression.expression) : expression;

const allOf = (kinds: readonly Kind[]): Kind => {
    const live = kinds.filter((kind) => kind !== 'skip');

    if (live.length === 0) {
        return 'skip';
    }

    return live.every((kind) => kind === 'action') ? 'action' : 'other';
};

const namesOf = (bindings: ModuleBindings, names: readonly string[]): ReadonlySet<string> =>
    new Set(names.flatMap((name) => [...localsOf(bindings, name)]));

/**
 * Every button row in one module. Pure.
 *
 * @param source - The module's text.
 * @param fileName - Its repo-relative path.
 * @returns One entry per row, in source order; empty when the file imports no overlay module.
 */
export function sheetFooterRows(source: string, fileName: string): readonly FooterRow[] {
    const file = parseModule(fileName, source);

    if (!valueBindingsOf(file, isOverlay).imported) {
        return [];
    }

    const buttons = localsOf(valueBindingsOf(file, isButtonModule), 'Button');
    const recipes = namesOf(valueBindingsOf(file, isUiModule), CLASS_RECIPES);
    const radix = valueBindingsOf(file, isRadix);
    const radixRoots = new Set([...radix.namespaces, ...radix.defaults.keys()]);
    const radixSlots = new Set([...RADIX_ACTIONS].flatMap((name) => [...localsOf(radix, name)]));
    const native = valueBindingsOf(file, isReactNative);
    const pressables = localsOf(native, 'Pressable');
    const views = localsOf(native, 'View');
    const stacks = namesOf(valueBindingsOf(file, isStackModule), STACKS);
    const dialogActions = localsOf(valueBindingsOf(file, isDialogActionsModule), 'DialogActions');

    const callsRecipe = (node: ts.Node): boolean =>
        (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && recipes.has(node.expression.text)) ||
        (ts.forEachChild(node, (child) => callsRecipe(child) || undefined) ?? false);

    const attribute = (opening: Opening, name: string): ts.JsxAttribute | undefined =>
        opening.attributes.properties.find(
            (property): property is ts.JsxAttribute =>
                ts.isJsxAttribute(property) && ts.isIdentifier(property.name) && property.name.text === name,
        );

    const isButtonRole = (opening: Opening): boolean => {
        const initializer = attribute(opening, 'accessibilityRole')?.initializer;

        return (
            initializer !== undefined &&
            (ts.isStringLiteral(initializer) ||
                (ts.isJsxExpression(initializer) &&
                    initializer.expression !== undefined &&
                    ts.isStringLiteralLike(initializer.expression))) &&
            (ts.isStringLiteral(initializer)
                ? initializer.text
                : ((initializer as ts.JsxExpression).expression as ts.StringLiteralLike).text) === 'button'
        );
    };

    const isAction = (opening: Opening): boolean => {
        const tag = opening.tagName;
        const className = attribute(opening, 'className')?.initializer;

        if (className !== undefined && callsRecipe(className)) {
            return true;
        }

        if (ts.isIdentifier(tag)) {
            return (
                buttons.has(tag.text) || radixSlots.has(tag.text) || (pressables.has(tag.text) && isButtonRole(opening))
            );
        }

        return (
            ts.isPropertyAccessExpression(tag) &&
            ts.isIdentifier(tag.expression) &&
            ((radixRoots.has(tag.expression.text) && RADIX_ACTIONS.has(tag.name.text)) ||
                (native.namespaces.has(tag.expression.text) && tag.name.text === 'Pressable' && isButtonRole(opening)))
        );
    };

    const isWrapper = (tag: ts.JsxTagNameExpression): boolean =>
        ts.isIdentifier(tag) && (/^[a-z]/u.test(tag.text) || views.has(tag.text) || stacks.has(tag.text));

    /** A JSX child list, flattened through fragments, as one kind per child. */
    const kindsOf = (children: readonly ts.JsxChild[]): readonly Kind[] =>
        children.flatMap((child): readonly Kind[] => {
            if (ts.isJsxText(child)) {
                return child.containsOnlyTriviaWhiteSpaces ? [] : ['other'];
            }

            if (ts.isJsxFragment(child)) {
                return kindsOf(child.children);
            }

            return [kindOf(child)];
        });

    const kindOfExpression = (expression: ts.Expression): Kind => {
        const inner = unwrap(expression);

        if (inner.kind === ts.SyntaxKind.NullKeyword || inner.kind === ts.SyntaxKind.FalseKeyword) {
            return 'skip';
        }

        if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
            return kindOfExpression(inner.right);
        }

        if (ts.isConditionalExpression(inner)) {
            return allOf([kindOfExpression(inner.whenTrue), kindOfExpression(inner.whenFalse)]);
        }

        if (ts.isJsxFragment(inner)) {
            return allOf(kindsOf(inner.children).length === 1 ? kindsOf(inner.children) : ['other']);
        }

        return ts.isJsxElement(inner) || ts.isJsxSelfClosingElement(inner) ? kindOf(inner) : 'other';
    };

    function kindOf(node: ts.JsxChild): Kind {
        if (ts.isJsxExpression(node)) {
            return node.expression === undefined ? 'skip' : kindOfExpression(node.expression);
        }

        if (ts.isJsxSelfClosingElement(node)) {
            return isAction(node) ? 'action' : 'other';
        }

        if (!ts.isJsxElement(node)) {
            return 'other';
        }

        if (isAction(node.openingElement)) {
            return 'action';
        }

        if (!isWrapper(node.openingElement.tagName)) {
            return 'other';
        }

        const inside = kindsOf(node.children).filter((kind) => kind !== 'skip');

        return inside.length === 1 && inside[0] === 'action' ? 'action' : 'other';
    }

    const found: FooterRow[] = [];

    const visit = (node: ts.Node): void => {
        if (ts.isJsxElement(node)) {
            const tag = node.openingElement.tagName;
            const live = kindsOf(node.children).filter((kind) => kind !== 'skip');
            const isRow = live.length >= 2 && live.every((kind) => kind === 'action');

            if (isRow && !(ts.isIdentifier(tag) && dialogActions.has(tag.text))) {
                found.push({ line: lineOf(file, node), text: node.openingElement.getText(file) });
            }
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}
