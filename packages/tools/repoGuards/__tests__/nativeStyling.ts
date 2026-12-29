/**
 * The native styling detector: every use of React Native's own styling in one module. Mobile UI is styled with
 * Tamagui only (owner rulings 2026-10-31, ADR-0080), and `nativeStylingRatchet.test.ts` holds the count of these uses
 * so it can only fall.
 *
 * One counted use is:
 *
 * - each entry of the object a `StyleSheet.create` call is given (a non-literal argument counts once);
 * - each other access to a `StyleSheet` member (`hairlineWidth`, `absoluteFill`, `flatten`, …);
 * - each JSX attribute named `style` or ending in `Style` (`contentContainerStyle`, …), whatever its value.
 *
 * The one attribute not counted is `barStyle` on React Native's `StatusBar`: it names the colour of the system icons.
 *
 * `StyleSheet` is React Native's when it is a value import from `react-native`, renamed or not, or reached through a
 * namespace import. Tamagui 3 has no `…Style` props of its own (a press or hover style is a `press:` modifier inside a
 * value), so a `…Style` attribute is React Native styling on any element. Reading is by the TypeScript parser: a
 * comment or a string that names `StyleSheet.create` is not a use.
 *
 * One exemption form exists: `// NATIVE-STYLE-ADAPTER: <reason>` on the line directly above a use. It is honoured only
 * in the design system (`ui/src`), for an Adapter over a style surface that has no Tamagui path yet (`Animated.Value`
 * styles, a third-party list's `contentContainerStyle`). Anywhere else the marker is refused, and the use still counts.
 *
 * @pattern Specification — one predicate over a parsed module, shared by the ratchet and its fixture table
 */
import ts from 'typescript';

import { parseModule } from './appSources.js';
import { isReactNative, localsOf, valueBindingsOf } from './moduleBindings.js';

/** One use: the line it is on (1-based) and its text. */
export interface NativeStylingUse {
    readonly line: number;
    readonly text: string;
}

/** What one module holds. */
export interface NativeStylingUses {
    /** The uses the ratchet counts. */
    readonly counted: readonly NativeStylingUse[];
    /** Uses under an honoured adapter exemption. */
    readonly exempt: readonly NativeStylingUse[];
    /** Exemption markers outside the design system, which are refused. */
    readonly misplacedExemptions: readonly NativeStylingUse[];
}

const DESIGN_SYSTEM = 'packages/apps/commise/ui/src/';

const EXEMPTION = /^\s*(?:\/\/|\{\/\*)\s*NATIVE-STYLE-ADAPTER:\s*\S/u;

const STYLE_ATTRIBUTE = /^(?:style|\w+Style)$/u;

interface StyleSheetBindings {
    readonly names: ReadonlySet<string>;
    readonly namespaces: ReadonlySet<string>;
}

function styleSheetBindingsOf(file: ts.SourceFile): StyleSheetBindings {
    const bindings = valueBindingsOf(file, isReactNative);

    return { names: localsOf(bindings, 'StyleSheet'), namespaces: bindings.namespaces };
}

/** The JSX tag names that are React Native's own `StatusBar` in this file. */
function statusBarTagsOf(file: ts.SourceFile): ReadonlySet<string> {
    const bindings = valueBindingsOf(file, isReactNative);

    return new Set([
        ...localsOf(bindings, 'StatusBar'),
        ...[...bindings.namespaces].map((name) => `${name}.StatusBar`),
    ]);
}

function isStyleSheet(expression: ts.Expression, { names, namespaces }: StyleSheetBindings): boolean {
    if (ts.isIdentifier(expression)) {
        return names.has(expression.text);
    }

    return (
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === 'StyleSheet' &&
        ts.isIdentifier(expression.expression) &&
        namespaces.has(expression.expression.text)
    );
}

/**
 * Whether a node is `StyleSheet` itself, used as a value other than through a member (`const SS = StyleSheet`,
 * `const { create } = StyleSheet`). Its later member accesses go through another name the detector cannot follow, so
 * the rebinding counts once instead. Pure.
 */
function isBareStyleSheet(node: ts.Expression, bindings: StyleSheetBindings): boolean {
    const { parent } = node;

    if (!isStyleSheet(node, bindings) || ts.isTypeQueryNode(parent)) {
        return false;
    }

    if (ts.isPropertyAccessExpression(parent) && (parent.expression === node || parent.name === node)) {
        return false;
    }

    return !ts.isImportSpecifier(parent);
}

/**
 * Every React Native styling use in one module. Pure.
 *
 * @param source - The module's text.
 * @param fileName - Its repo-relative path, which decides whether an exemption is honoured.
 * @returns The counted uses, the exempt ones, and any refused exemption markers.
 */
export function nativeStylingUses(source: string, fileName: string): NativeStylingUses {
    const file = parseModule(fileName, source);
    const lines = source.split('\n');
    const bindings = styleSheetBindingsOf(file);
    const statusBarTags = statusBarTagsOf(file);
    const honours = fileName.startsWith(DESIGN_SYSTEM);
    const counted: NativeStylingUse[] = [];
    const exempt: NativeStylingUse[] = [];
    const misplacedExemptions: NativeStylingUse[] = [];

    const record = (node: ts.Node): void => {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        const use = { line, text: node.getText(file) };
        const marked = line >= 2 && EXEMPTION.test(lines[line - 2] ?? '');

        if (marked && honours) {
            exempt.push(use);

            return;
        }

        if (marked) {
            misplacedExemptions.push({ line: line - 1, text: (lines[line - 2] ?? '').trim() });
        }

        counted.push(use);
    };

    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAccessExpression(node) && isStyleSheet(node.expression, bindings)) {
            const call = node.parent;

            if (node.name.text === 'create' && ts.isCallExpression(call) && call.expression === node) {
                const [argument] = call.arguments;

                if (argument !== undefined && ts.isObjectLiteralExpression(argument)) {
                    argument.properties.forEach(record);
                } else {
                    record(call);
                }
            } else {
                record(node);
            }
        }

        if (ts.isExpression(node) && isBareStyleSheet(node, bindings)) {
            record(node);
        }

        if (
            ts.isJsxAttribute(node) &&
            STYLE_ATTRIBUTE.test(node.name.getText(file)) &&
            // `StatusBar`'s `barStyle` names the colour of the system icons, not a style.
            !(node.name.getText(file) === 'barStyle' && statusBarTags.has(node.parent.parent.tagName.getText(file)))
        ) {
            record(node);
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return { counted, exempt, misplacedExemptions };
}

/**
 * Whether a file may record a new adapter exemption: it is in the design system, ADR-0080 section 5 lists it (the ADR is
 * the single register, so an unlisted path is never admitted), and no committed baseline ever counted a use in it, so the
 * marker cannot turn styling the ratchet still owes a migration into an exemption. Pure.
 *
 * @param countedHistory - The counted-use map of every committed baseline version.
 * @param registered - The paths ADR-0080 section 5 lists.
 * @returns The admission rule for the exemption map.
 */
export function admitsAdapterExemption(
    countedHistory: readonly Readonly<Record<string, number>>[],
    registered: ReadonlySet<string>,
): (file: string) => boolean {
    return (file) =>
        file.startsWith(DESIGN_SYSTEM) &&
        registered.has(file) &&
        countedHistory.every((counts) => (counts[file] ?? 0) === 0);
}
