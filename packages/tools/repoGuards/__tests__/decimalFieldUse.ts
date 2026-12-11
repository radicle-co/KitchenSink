/**
 * The readers behind the decimal-field guard (003A U12, R2-KTD11): a number a cook types is read by the format tag's own
 * parser, never by `Number()`. Reading is by the TypeScript PARSER, so a comment or a docblock that names `Number` is no
 * use of it.
 *
 * Known limit: the reader sees a call by its callee name in the file it reads. A value handed to another file that
 * parses it there is held by the guard's list of the files that must reach the locale parser.
 */
import ts from 'typescript';

import { lineOf, parseModule } from './appSources.js';

/** One finding: the 1-based line and a short reason. */
export interface Finding {
    readonly line: number;
    readonly reason: string;
}

/** The keyboard hints that say "this field takes a number". */
const NUMERIC_HINTS: ReadonlySet<string> = new Set(['decimal', 'numeric', 'decimal-pad', 'number-pad']);

/** The calls that read a number out of text without a region. */
const BARE_PARSERS: ReadonlySet<string> = new Set([
    'Number',
    'parseFloat',
    'parseInt',
    'Number.parseFloat',
    'Number.parseInt',
]);

function calleeText(call: ts.CallExpression): string | undefined {
    const callee = call.expression;

    if (ts.isIdentifier(callee)) {
        return callee.text;
    }

    return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
        ? `${callee.expression.text}.${callee.name.text}`
        : undefined;
}

/** The JSX props that carry a keyboard hint. */
const HINT_PROPS: ReadonlySet<string> = new Set(['inputMode', 'keyboardType']);

/** Whether `node` holds a numeric hint literal anywhere inside it (`n ? 'decimal-pad' : 'default'` does). */
function holdsNumericLiteral(node: ts.Node): boolean {
    return (
        (ts.isStringLiteralLike(node) && NUMERIC_HINTS.has(node.text)) ||
        ts.forEachChild(node, holdsNumericLiteral) === true
    );
}

/** Whether `value` is a plain literal that is no numeric hint (`"url"`, `{'text'}`). */
function isOtherLiteral(value: ts.Node): boolean {
    const inner = ts.isJsxExpression(value) && value.expression !== undefined ? value.expression : value;

    return ts.isStringLiteralLike(inner) && !NUMERIC_HINTS.has(inner.text);
}

/** Whether `node` is a `type="number"` input or a `.valueAsNumber` read: both parse in the browser, with its region. */
function isNativeNumberRead(node: ts.Node, file: ts.SourceFile): boolean {
    if (ts.isPropertyAccessExpression(node)) {
        return node.name.text === 'valueAsNumber';
    }

    return (
        ts.isJsxAttribute(node) &&
        node.name.getText(file) === 'type' &&
        node.initializer !== undefined &&
        holdsLiteral(node.initializer, 'number')
    );
}

function holdsLiteral(node: ts.Node, text: string): boolean {
    return (
        (ts.isStringLiteralLike(node) && node.text === text) ||
        ts.forEachChild(node, (c) => holdsLiteral(c, text)) === true
    );
}

/**
 * The places a module says a field takes a number: a `type="number"` input, a `valueAsNumber` read, a JSX `inputMode` or `keyboardType` that names a numeric keyboard
 * (`inputMode="decimal"`, `keyboardType={n ? 'decimal-pad' : 'default'}`), or whose value is not a literal at all
 * (`inputMode={inputMode}`: the hint arrives from elsewhere, so the file is audited).
 *
 * @param fileName - The module's name.
 * @param source - Its text.
 */
export function numericEntryHints(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);
    const found: Finding[] = [];

    const visit = (node: ts.Node): void => {
        if (
            ts.isJsxAttribute(node) &&
            HINT_PROPS.has(node.name.getText(file)) &&
            node.initializer !== undefined &&
            (holdsNumericLiteral(node.initializer) || !isOtherLiteral(node.initializer))
        ) {
            found.push({ line: lineOf(file, node), reason: `a field that may take a number (${node.getText(file)})` });
        }

        if (isNativeNumberRead(node, file)) {
            found.push({ line: lineOf(file, node), reason: `a number read by the browser (${node.getText(file)})` });
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}

/**
 * The calls that read a number out of text with no region: `Number(...)`, `parseFloat(...)`, `parseInt(...)`.
 *
 * @param fileName - The module's name.
 * @param source - Its text.
 */
export function regionBlindParses(fileName: string, source: string): readonly Finding[] {
    const file = parseModule(fileName, source);
    const found: Finding[] = [];

    const visit = (node: ts.Node): void => {
        const name = ts.isCallExpression(node) ? calleeText(node) : undefined;

        if (name !== undefined && BARE_PARSERS.has(name)) {
            found.push({ line: lineOf(file, node), reason: `${name}() reads a number with no region` });
        }

        ts.forEachChild(node, visit);
    };

    visit(file);

    return found;
}

/** Whether a module imports (or re-reads) the named export from a module whose path contains `from`. */
export function importsFrom(fileName: string, source: string, name: string, from: string): boolean {
    const file = parseModule(fileName, source);

    return file.statements.some(
        (statement) =>
            ts.isImportDeclaration(statement) &&
            ts.isStringLiteral(statement.moduleSpecifier) &&
            statement.moduleSpecifier.text.includes(from) &&
            statement.importClause?.namedBindings !== undefined &&
            ts.isNamedImports(statement.importClause.namedBindings) &&
            statement.importClause.namedBindings.elements.some((element) => element.name.text === name),
    );
}

/** Whether a module imports `name` and calls it: an import left beside a `Number(text)` read does not count. */
export function callsImported(fileName: string, source: string, name: string): boolean {
    const file = parseModule(fileName, source);
    const imported = file.statements.some(
        (statement) =>
            ts.isImportDeclaration(statement) &&
            statement.importClause?.namedBindings !== undefined &&
            ts.isNamedImports(statement.importClause.namedBindings) &&
            statement.importClause.namedBindings.elements.some((element) => element.name.text === name),
    );
    const called = (node: ts.Node): boolean =>
        (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) ||
        ts.forEachChild(node, called) === true;

    return imported && called(file);
}
