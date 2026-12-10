/**
 * Finds every BUTTON ROW in a sheet or dialog: a JSX element whose children are two or more buttons and nothing else.
 * `DialogActions` owns how the footer of a sheet or dialog lays out (stacked below a measured width, one end-aligned
 * row from it), so a row built by hand beside it is a copy of that rule and drifts. See `sheetFooterActions.test.ts`
 * for the shapes counted and the shapes that are not.
 *
 * Read from the parsed module, so a commented-out row is trivia and never a node. Every name is identified by its
 * import binding, so a renamed import still counts.
 *
 * Each name below counts whether it is imported by name or read as a member of a namespace import (`import * as NS`):
 * `Button`, `buttonSurfaceClass`, `dialogActionSlotClass`, `DialogActions`, `Stack`, `XStack`, `YStack`, `View`,
 * `Pressable`, the Radix `Close`, `Cancel` and `Action`, and `Fragment` from `react`. A default import of `react` or
 * of a Radix module counts as a namespace.
 *
 * - Scope: a file that imports a value from an overlay module ({@link OVERLAY_MODULES}).
 * - An ACTION builds a button: a `Button` from `@commise/ui/button`; an element whose `className` calls
 *   `buttonSurfaceClass` or `dialogActionSlotClass`; a Radix `X.Close`, `X.Cancel` or `X.Action` where `X` is bound
 *   from a Radix dialog module; a `Pressable` from `react-native` with `accessibilityRole="button"`.
 * - A BUTTON ROW is an element other than `DialogActions` whose children, once whitespace, empty expression containers
 *   (a JSX comment), `null` and `false` are dropped, number two or more and are ALL actions. Children are read through
 *   expression containers, `&&`, ternaries and fragments (`<>` or `Fragment`), never into a component outside the
 *   layout list. A child is an action, or a layout wrapper whose own content reduces to exactly one action: an
 *   intrinsic element, `View` from `react-native`, or `View`, `Stack`, `XStack` and `YStack` from `tamagui`.
 *
 * Named limits, each pinned by a passing fixture: JSX held in a local `const` and placed later, and a row built by
 * `.map` or an array literal, are not read through (a fragment of buttons held in a const, or returned, is the same
 * limit: only a fragment handed straight to a prop, or one its parent element does not read, is a row of its own); a
 * raw `<button>` that wears no class recipe is not an action; and an element that mixes buttons with other content
 * (text, fields) is not a row, so a footer built that way passes. The const, return and `.map` limits hold for
 * `<>` and `Fragment` alike. A fragment row held by `DialogActions` (directly, or through other fragments, a ternary
 * or `&&`) is the footer itself and is not a row. A fragment of buttons nested inside an outer fragment that is
 * returned, held in a const or built in `.map` is a row of its own, even when the result is rendered inside
 * `DialogActions`, because the climb to its holder stops there.
 *
 * @pattern Specification — one predicate over a parsed module, shared by the guard test and its fixture table
 */
import ts from 'typescript';

import { lineOf, parseModule } from './appSources.js';
import { isReactNative, localsOf, valueBindingsOf, type ModuleBindings } from './moduleBindings.js';
import { unwrapBase } from './tamaguiElements.js';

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

const RADIX_ACTIONS = ['Close', 'Cancel', 'Action'] as const;

const TAMAGUI_WRAPPERS = ['Stack', 'XStack', 'YStack', 'View'] as const;

const CLASS_RECIPES = ['buttonSurfaceClass', 'dialogActionSlotClass'] as const;

const isOverlay = (specifier: string): boolean => OVERLAY_MODULES.includes(specifier);

const isRadix = (specifier: string): boolean => RADIX_MODULES.includes(specifier);

const isButtonModule = (specifier: string): boolean => specifier === '@commise/ui/button';

/** The two design system leaves that export a class recipe. */
const isUiModule = (specifier: string): boolean => /^@commise\/ui\/(?:button|dialog-actions)$/u.test(specifier);

const isTamagui = (specifier: string): boolean => specifier === 'tamagui';

const isReact = (specifier: string): boolean => specifier === 'react';

const isDialogActionsModule = (specifier: string): boolean => specifier === '@commise/ui/dialog-actions';

type Kind = 'action' | 'other';

/** Where a node ends up: handed to an attribute, a child of `holder`, or somewhere else (a const, a return). */
type Placement =
    | { readonly place: 'attribute' | 'elsewhere'; readonly readByParent: boolean }
    | { readonly place: 'child'; readonly holder: ts.JsxElement | ts.JsxFragment; readonly readByParent: boolean };

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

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
    if (!OVERLAY_MODULES.some((module) => source.includes(module))) {
        return [];
    }

    const file = parseModule(fileName, source);

    if (!valueBindingsOf(file, isOverlay).imported) {
        return [];
    }

    const buttonModule = valueBindingsOf(file, isButtonModule);
    const buttons = localsOf(buttonModule, 'Button');
    const uiModule = valueBindingsOf(file, isUiModule);
    const dialogActionsModule = valueBindingsOf(file, isDialogActionsModule);
    const recipes = namesOf(uiModule, CLASS_RECIPES);
    const radix = valueBindingsOf(file, isRadix);
    const radixRoots = new Set([...radix.namespaces, ...radix.defaults.keys()]);
    const radixSlots = namesOf(radix, RADIX_ACTIONS);
    const native = valueBindingsOf(file, isReactNative);
    const pressables = localsOf(native, 'Pressable');
    const views = localsOf(native, 'View');
    const tamagui = valueBindingsOf(file, isTamagui);
    const tamaguiWrappers = namesOf(tamagui, TAMAGUI_WRAPPERS);
    const react = valueBindingsOf(file, isReact);
    const reactRoots = new Set([...react.namespaces, ...react.defaults.keys()]);
    const fragments = localsOf(react, 'Fragment');
    const dialogActions = localsOf(dialogActionsModule, 'DialogActions');

    /** `<NS.name>` where `NS` is one of `namespaces` (`import * as NS`) and `name` is in `names`. */
    const isMember = (tag: ts.Node, namespaces: ReadonlySet<string>, names: readonly string[]): boolean =>
        ts.isPropertyAccessExpression(tag) &&
        ts.isIdentifier(tag.expression) &&
        namespaces.has(tag.expression.text) &&
        names.includes(tag.name.text);

    const isDialogActions = (tag: ts.JsxTagNameExpression): boolean =>
        ts.isIdentifier(tag)
            ? dialogActions.has(tag.text)
            : isMember(tag, dialogActionsModule.namespaces, ['DialogActions']);

    const callsRecipe = (node: ts.Node): boolean =>
        (ts.isCallExpression(node) &&
            ((ts.isIdentifier(node.expression) && recipes.has(node.expression.text)) ||
                isMember(node.expression, uiModule.namespaces, CLASS_RECIPES))) ||
        (ts.forEachChild(node, (child) => callsRecipe(child) || undefined) ?? false);

    const attribute = (opening: Opening, name: string): ts.JsxAttribute | undefined =>
        opening.attributes.properties.find(
            (property): property is ts.JsxAttribute =>
                ts.isJsxAttribute(property) && ts.isIdentifier(property.name) && property.name.text === name,
        );

    const isButtonRole = (opening: Opening): boolean =>
        ['accessibilityRole', 'role'].some((name) => {
            const initializer = attribute(opening, name)?.initializer;
            const value =
                initializer !== undefined && ts.isJsxExpression(initializer) ? initializer.expression : initializer;

            return value !== undefined && ts.isStringLiteralLike(value) && value.text === 'button';
        });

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
            isMember(tag, buttonModule.namespaces, ['Button']) ||
            isMember(tag, radixRoots, RADIX_ACTIONS) ||
            (isMember(tag, native.namespaces, ['Pressable']) && isButtonRole(opening))
        );
    };

    const isWrapper = (tag: ts.JsxTagNameExpression): boolean =>
        ts.isIdentifier(tag)
            ? /^[a-z]/u.test(tag.text) || views.has(tag.text) || tamaguiWrappers.has(tag.text)
            : isMember(tag, tamagui.namespaces, TAMAGUI_WRAPPERS) || isMember(tag, native.namespaces, ['View']);

    /** The children of a `<>` or a `<Fragment>` (from react, or `NS.Fragment`); `undefined` for any other node. */
    const fragmentChildren = (node: ts.Node): readonly ts.JsxChild[] | undefined => {
        if (ts.isJsxFragment(node)) {
            return node.children;
        }

        if (!ts.isJsxElement(node)) {
            return undefined;
        }

        const tag = node.openingElement.tagName;

        return (ts.isIdentifier(tag) && fragments.has(tag.text)) || isMember(tag, reactRoots, ['Fragment'])
            ? node.children
            : undefined;
    };

    /** A JSX child list, flattened through fragments, expression containers, `&&` and ternaries: one kind per child. */
    const kindsOf = (children: readonly ts.JsxChild[]): readonly Kind[] =>
        children.flatMap((child): readonly Kind[] => {
            if (ts.isJsxText(child)) {
                return child.containsOnlyTriviaWhiteSpaces ? [] : ['other'];
            }

            const inner = fragmentChildren(child);

            return inner === undefined ? [...kindsOfNode(child)] : kindsOf(inner);
        });

    function kindsOfExpression(expression: ts.Expression): readonly Kind[] {
        const inner = unwrapBase(expression);

        if (inner.kind === ts.SyntaxKind.NullKeyword || inner.kind === ts.SyntaxKind.FalseKeyword) {
            return [];
        }

        if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
            return kindsOfExpression(inner.right);
        }

        if (ts.isConditionalExpression(inner)) {
            const whenTrue = kindsOfExpression(inner.whenTrue);
            const whenFalse = kindsOfExpression(inner.whenFalse);

            if (whenTrue.includes('other') || whenFalse.includes('other')) {
                return ['other'];
            }

            return whenFalse.length > whenTrue.length ? whenFalse : whenTrue;
        }

        const innerChildren = fragmentChildren(inner);

        if (innerChildren !== undefined) {
            return kindsOf(innerChildren);
        }

        return ts.isJsxElement(inner) || ts.isJsxSelfClosingElement(inner) ? kindsOfNode(inner) : ['other'];
    }

    function kindsOfNode(node: ts.JsxChild): readonly Kind[] {
        if (ts.isJsxExpression(node)) {
            return node.expression === undefined ? [] : kindsOfExpression(node.expression);
        }

        if (ts.isJsxSelfClosingElement(node)) {
            return [isAction(node) ? 'action' : 'other'];
        }

        if (!ts.isJsxElement(node)) {
            return ['other'];
        }

        if (isAction(node.openingElement)) {
            return ['action'];
        }

        if (!isWrapper(node.openingElement.tagName)) {
            return ['other'];
        }

        const inside = kindsOf(node.children);

        return [inside.length === 1 && inside[0] === 'action' ? 'action' : 'other'];
    }

    const isRowOf = (children: readonly ts.JsxChild[]): boolean => {
        const kinds = kindsOf(children);

        return kinds.length >= 2 && kinds.every((kind) => kind === 'action');
    };

    /**
     * One step of the climb out of a fragment: whether it is still read by `parent`, or `undefined` when `parent` is
     * not a wrapper. `readByParent` stays true only along the path `kindsOfExpression` itself follows: through
     * parentheses, `as`, `satisfies` and `!`, the right of `&&`, and a ternary branch whose other branch holds no
     * `other`.
     */
    const readThrough = (parent: ts.Node, node: ts.Node, readByParent: boolean): boolean | undefined => {
        if (
            ts.isParenthesizedExpression(parent) ||
            ts.isAsExpression(parent) ||
            ts.isSatisfiesExpression(parent) ||
            ts.isNonNullExpression(parent)
        ) {
            return readByParent;
        }

        if (ts.isBinaryExpression(parent)) {
            return (
                readByParent &&
                parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                parent.right === node
            );
        }

        if (ts.isConditionalExpression(parent)) {
            const other = parent.whenTrue === node ? parent.whenFalse : parent.whenTrue;

            return readByParent && parent.condition !== node && !kindsOfExpression(other).includes('other');
        }

        return undefined;
    };

    const placeOf = (holder: ts.Node, readByParent: boolean): Placement => {
        if (ts.isJsxAttribute(holder)) {
            return { place: 'attribute', readByParent };
        }

        return ts.isJsxElement(holder) || ts.isJsxFragment(holder)
            ? { place: 'child', holder, readByParent }
            : { place: 'elsewhere', readByParent };
    };

    /**
     * Where a fragment ends up, climbing through the wrappers around it: `child` of an element or fragment,
     * `attribute` value, or `elsewhere` (a const, a return, an argument). A fragment its parent does not read is a
     * row of its own.
     */
    const placementOf = (fragment: ts.Node): Placement => {
        let node: ts.Node = fragment;
        let readByParent = true;

        for (;;) {
            const parent: ts.Node = node.parent;
            const next = readThrough(parent, node, readByParent);

            if (next !== undefined) {
                node = parent;
                readByParent = next;
            } else if (ts.isJsxExpression(parent)) {
                return placeOf(parent.parent, readByParent);
            } else {
                return placeOf(parent, readByParent);
            }
        }
    };

    /** True when the first holder above `placement` that is not itself a fragment is a `DialogActions`. */
    const isHeldByDialogActions = (placement: Placement): boolean => {
        let current = placement;

        while (current.place === 'child') {
            if (fragmentChildren(current.holder) === undefined) {
                return ts.isJsxElement(current.holder) && isDialogActions(current.holder.openingElement.tagName);
            }

            current = placementOf(current.holder);
        }

        return false;
    };

    const found: FooterRow[] = [];

    const visit = (node: ts.Node): void => {
        const kids = fragmentChildren(node);

        if (kids !== undefined) {
            if (isRowOf(kids)) {
                const placement = placementOf(node);
                const handedOn =
                    placement.place === 'attribute' ||
                    (placement.place === 'child' && !placement.readByParent && !isHeldByDialogActions(placement));

                if (handedOn) {
                    found.push({
                        line: lineOf(file, node),
                        text: ts.isJsxElement(node) ? node.openingElement.getText(file) : '<>',
                    });
                }
            }
        } else if (ts.isJsxElement(node) && isRowOf(node.children) && !isDialogActions(node.openingElement.tagName)) {
            found.push({ line: lineOf(file, node), text: node.openingElement.getText(file) });
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}
