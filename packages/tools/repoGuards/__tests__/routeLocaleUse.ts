/**
 * The readers behind the route-locale guards (003A U12, T006b; ADR-0107, R2-KTD4 and R2-KTD7). A locale in the app has
 * two tags. `useRouteLocale()` is the route tag: it names the address and picks the text. `useLocale()` is the format
 * tag: it picks dates and numbers, and it is NOT an address (`en-BR` formats as `en-001`, `en-XA` as `en-US`). The
 * compiler cannot tell them apart (both are strings), so these readers do, by the TypeScript PARSER.
 *
 * Known limit: the readers follow a value only through a `const x = useLocale()` in the same file, and match a call
 * by its callee name. A value passed down as a parameter and built into a path there is not seen.
 */
import ts from 'typescript';

import { lineOf, parseModule } from './appSources.js';

/** One finding: the 1-based line and a short reason. */
export interface Finding {
    readonly line: number;
    readonly reason: string;
}

/** A callee whose name says it builds an address. */
const PATH_BUILDER_NAME = /(?:href|path|url)$/iu;

/** The names a message lookup takes its locale from. */
const MESSAGE_LOOKUPS: ReadonlySet<string> = new Set([
    'resolveMessages',
    'servedLocaleOf',
    'getDictionary',
    'quoteLanguageOf',
]);

/** Names that hold a route or catalog tag, never a format tag. */
const NON_FORMAT_NAMES: ReadonlySet<string> = new Set([
    'route',
    'routeLocale',
    'DEFAULT_LOCALE',
    'DEFAULT_ROUTE_LOCALE',
]);

function calleeName(call: ts.CallExpression): string | undefined {
    const callee = call.expression;

    if (ts.isIdentifier(callee)) {
        return callee.text;
    }

    return ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
}

/** Whether `node` is a call of the named hook, `useLocale()` for example. */
function isHookCall(node: ts.Node, hook: string): boolean {
    return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === hook;
}

/** The names bound by `const x = <hook>()`. */
function namesBoundTo(file: ts.SourceFile, hook: string): ReadonlySet<string> {
    const names = new Set<string>();

    const visit = (node: ts.Node): void => {
        if (
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            node.initializer !== undefined &&
            isHookCall(node.initializer, hook)
        ) {
            names.add(node.name.text);
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return names;
}

/** Whether `node` is the value of `useLocale()`: the call itself, or an identifier bound to it. */
function isFormatTag(node: ts.Node, bound: ReadonlySet<string>): boolean {
    return isHookCall(node, 'useLocale') || (ts.isIdentifier(node) && bound.has(node.text));
}

/** The nodes of the file, depth first. */
function everyNode(file: ts.SourceFile): readonly ts.Node[] {
    const nodes: ts.Node[] = [];

    const visit = (node: ts.Node): void => {
        nodes.push(node);
        ts.forEachChild(node, visit);
    };

    visit(file);

    return nodes;
}

/**
 * Whether a template is an address built from the value: a substitution of it that follows a `/` in the text, as in
 * `/${l}/x`, `${base}/${l}` or `${origin}/${l}`. Pure.
 */
function templateBuildsPath(node: ts.TemplateExpression, held: (expression: ts.Expression) => boolean): boolean {
    return node.templateSpans.some(
        (span, index) =>
            held(span.expression) &&
            (index === 0 ? node.head.text : node.templateSpans[index - 1].literal.text).endsWith('/'),
    );
}

/**
 * Where a file that calls `useLocale()` builds a path from it: a template or `'/' + x` that starts with `/` and holds
 * the value, or a call to a path-building function (`...Href`, `...Path`, `...Url`) that takes it. Pure.
 */
export function pathsBuiltFromFormatTag(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);
    const bound = namesBoundTo(file, 'useLocale');
    const holds = (expression: ts.Expression): boolean => isFormatTag(expression, bound);
    const found: Finding[] = [];

    for (const node of everyNode(file)) {
        if (ts.isTemplateExpression(node) && templateBuildsPath(node, holds)) {
            found.push({
                line: lineOf(file, node),
                reason: 'an address is built from useLocale(); use useRouteLocale()',
            });
        }

        if (
            ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
            ts.isStringLiteralLike(node.left) &&
            node.left.text.startsWith('/') &&
            holds(node.right)
        ) {
            found.push({
                line: lineOf(file, node),
                reason: 'an address is built from useLocale(); use useRouteLocale()',
            });
        }

        if (ts.isCallExpression(node)) {
            const name = calleeName(node);

            if (name !== undefined && PATH_BUILDER_NAME.test(name) && node.arguments.some(holds)) {
                found.push({ line: lineOf(file, node), reason: `${name}() takes useLocale(); use useRouteLocale()` });
            }
        }
    }

    return found;
}

/** The first argument of `new Intl.X(...)` or `value.toLocale*String(...)`, or nothing when `node` is neither. Pure. */
function formatterFirstArgument(node: ts.Node): ts.Expression | undefined {
    if (
        (ts.isNewExpression(node) || ts.isCallExpression(node)) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'Intl'
    ) {
        return node.arguments?.[0];
    }

    if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        /^toLocale\w*String$/u.test(node.expression.name.text)
    ) {
        return node.arguments[0];
    }

    return undefined;
}

/**
 * Where an `Intl` constructor or a `toLocale*String` call takes the route tag, the catalog language or a default as its
 * first argument. Only the format tag (`useLocale()`, `formatTagFor()`, or a parameter that carries one) is allowed
 * there. Pure.
 */
export function intlTakingNonFormatTag(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);
    const routeBound = namesBoundTo(file, 'useRouteLocale');
    const found: Finding[] = [];
    const refused = (argument: ts.Expression | undefined): boolean =>
        argument !== undefined &&
        (isHookCall(argument, 'useRouteLocale') ||
            (ts.isIdentifier(argument) && (routeBound.has(argument.text) || NON_FORMAT_NAMES.has(argument.text))));

    for (const node of everyNode(file)) {
        if (refused(formatterFirstArgument(node))) {
            found.push({
                line: lineOf(file, node),
                reason: 'a formatter takes the route tag; it takes the format tag',
            });
        }
    }

    return found;
}

/** Where a message lookup takes the value of `useLocale()`: text resolves from the route tag, never the format tag. Pure. */
export function messageLookupsFromFormatTag(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);
    const bound = namesBoundTo(file, 'useLocale');
    const found: Finding[] = [];

    for (const node of everyNode(file)) {
        if (ts.isCallExpression(node)) {
            const name = calleeName(node);

            if (name !== undefined && MESSAGE_LOOKUPS.has(name) && node.arguments.some((a) => isFormatTag(a, bound))) {
                found.push({
                    line: lineOf(file, node),
                    reason: `${name}() takes useLocale(); text resolves from the route tag`,
                });
            }
        }
    }

    return found;
}

/**
 * Where JSX carries `suppressHydrationWarning`. A formatted date or number is formatted on the server and passed as
 * text, or rendered after mount (R2-KTD7); a suppressed mismatch is never patched by React. No app file needs the
 * attribute, so any use is refused, with no exemption to maintain. Pure.
 */
export function suppressedHydrationWarnings(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);

    return everyNode(file)
        .filter((node) => ts.isJsxAttribute(node) && node.name.getText(file) === 'suppressHydrationWarning')
        .map((node) => ({ line: lineOf(file, node), reason: 'suppressHydrationWarning hides a hydration mismatch' }));
}
