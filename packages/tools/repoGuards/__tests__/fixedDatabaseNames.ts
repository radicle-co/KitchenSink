/**
 * Finds the database names a LOCAL e2e tier hard-codes: a string literal that reaches a place which names a database.
 *
 * The places are a `database` or `databaseName` property and a `CREATE DATABASE` statement. The value there is followed
 * back through constants, arrays, loop variables, default parameters and the arguments of calls, within a file and,
 * for an exported declaration, across the tier's files. A value a CALL returns is not a literal, which is how a name
 * from `runDatabaseName(…)` passes.
 *
 * ⚠️ Declarations are matched by name, not by scope, so two same-named variables in one file are read as one. That
 * reports too much, never too little.
 */
import ts from 'typescript';

import { parseSource } from './roleSplitSources.js';

/** A hard-coded name and the file that states it. */
export interface FixedDatabaseName {
    readonly path: string;
    readonly name: string;
}

/** Every server has the maintenance database, and no suite creates it. */
const MAINTENANCE_DATABASE = 'postgres';

/** The properties that name a database. */
const NAME_PROPERTY = /^(?:database|databaseName)$/u;

/** The statement, up to the name. */
const CREATE_DATABASE = /\bcreate\s+database\s+"?/iu;

/** Every descendant of `root` that satisfies `is`. Pure. */
function nodesOf<Node extends ts.Node>(root: ts.Node, is: (node: ts.Node) => node is Node): readonly Node[] {
    const found: Node[] = [];

    const visit = (node: ts.Node): void => {
        if (is(node)) {
            found.push(node);
        }

        ts.forEachChild(node, visit);
    };

    visit(root);

    return found;
}

/** Whether a declaration's own statement carries `export`. Pure. */
const isExported = (node: ts.Node): boolean =>
    (ts.getCombinedModifierFlags(node as ts.Declaration) & ts.ModifierFlags.Export) !== 0;

/** The function a parameter belongs to, and the name it is called by. Pure. */
function calleeOf(
    parameter: ts.ParameterDeclaration,
): { readonly name: string; readonly exported: boolean } | undefined {
    const owner = parameter.parent;
    const named = ts.isFunctionDeclaration(owner) ? owner : owner.parent;

    if ((ts.isFunctionDeclaration(named) || ts.isVariableDeclaration(named)) && named.name !== undefined) {
        return ts.isIdentifier(named.name) ? { name: named.name.text, exported: isExported(named) } : undefined;
    }

    return undefined;
}

/**
 * The hard-coded database names in a tier.
 *
 * @param sources - The tier's files: repo-relative path to source text.
 * @returns Each name once per file that states it, in file order. Pure.
 */
export function fixedDatabaseNames(sources: ReadonlyMap<string, string>): readonly FixedDatabaseName[] {
    const files = [...sources].map(([path, text]) => parseSource(path, text));
    const found = new Map<string, FixedDatabaseName>();

    /** Follow `expression` back to the literals it can hold. */
    const trace = (expression: ts.Node | undefined, seen: Set<ts.Node>): void => {
        if (expression === undefined || seen.has(expression)) {
            return;
        }

        seen.add(expression);

        if (ts.isStringLiteralLike(expression)) {
            if (expression.text !== MAINTENANCE_DATABASE) {
                const path = expression.getSourceFile().fileName;

                found.set(`${path}:${expression.text}`, { path, name: expression.text });
            }
        } else if (ts.isIdentifier(expression)) {
            traceName(expression, seen);
        } else if (ts.isArrayLiteralExpression(expression)) {
            expression.elements.forEach((element) => trace(element, seen));
        } else if (ts.isConditionalExpression(expression)) {
            trace(expression.whenTrue, seen);
            trace(expression.whenFalse, seen);
        } else if (
            ts.isAsExpression(expression) ||
            ts.isSatisfiesExpression(expression) ||
            ts.isParenthesizedExpression(expression) ||
            ts.isSpreadElement(expression)
        ) {
            trace(expression.expression, seen);
        }
    };

    /** Follow a name to its declarations: those in its own file, and the exported ones elsewhere in the tier. */
    const traceName = (name: ts.Identifier, seen: Set<ts.Node>): void => {
        for (const file of files) {
            const visible = (node: ts.Node): boolean => file === name.getSourceFile() || isExported(node);

            for (const declaration of nodesOf(file, ts.isVariableDeclaration)) {
                if (
                    !ts.isIdentifier(declaration.name) ||
                    declaration.name.text !== name.text ||
                    !visible(declaration)
                ) {
                    continue;
                }

                const loop = declaration.parent.parent;

                trace(ts.isForOfStatement(loop) ? loop.expression : declaration.initializer, seen);
            }

            if (file !== name.getSourceFile()) {
                continue;
            }

            for (const parameter of nodesOf(file, ts.isParameter)) {
                if (ts.isIdentifier(parameter.name) && parameter.name.text === name.text) {
                    trace(parameter.initializer, seen);
                    traceArguments(parameter, seen);
                }
            }
        }
    };

    /** Follow a parameter to what its callers pass. */
    const traceArguments = (parameter: ts.ParameterDeclaration, seen: Set<ts.Node>): void => {
        const callee = calleeOf(parameter);
        const index = parameter.parent.parameters.indexOf(parameter);

        if (callee === undefined) {
            return;
        }

        for (const file of files.filter((each) => callee.exported || each === parameter.getSourceFile())) {
            for (const call of nodesOf(file, ts.isCallExpression)) {
                if (ts.isIdentifier(call.expression) && call.expression.text === callee.name) {
                    trace(call.arguments[index], seen);
                }
            }
        }
    };

    for (const file of files) {
        for (const property of nodesOf(file, ts.isPropertyAssignment)) {
            if (NAME_PROPERTY.test(property.name.getText())) {
                trace(property.initializer, new Set());
            }
        }

        for (const property of nodesOf(file, ts.isShorthandPropertyAssignment)) {
            if (NAME_PROPERTY.test(property.name.text)) {
                trace(property.name, new Set());
            }
        }

        for (const text of nodesOf(file, ts.isStringLiteralLike)) {
            const name = new RegExp(`${CREATE_DATABASE.source}([a-z0-9_]+)`, 'iu').exec(text.text)?.[1];

            if (name !== undefined) {
                found.set(`${file.fileName}:${name}`, { path: file.fileName, name });
            }
        }

        for (const template of nodesOf(file, ts.isTemplateExpression)) {
            const parts = [template.head, ...template.templateSpans.map((span) => span.literal)];

            parts.forEach((part, index) => {
                const statement = CREATE_DATABASE.exec(part.text);

                if (statement === null) {
                    return;
                }

                const name = /^[a-z0-9_]+/iu.exec(part.text.slice(statement.index + statement[0].length))?.[0];

                if (name === undefined) {
                    trace(template.templateSpans[index]?.expression, new Set());
                } else {
                    found.set(`${file.fileName}:${name}`, { path: file.fileName, name });
                }
            });
        }
    }

    return [...found.values()];
}
