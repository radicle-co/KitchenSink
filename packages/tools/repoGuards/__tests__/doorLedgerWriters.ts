/**
 * The calls in one file that name the door's ledger file: a call of `ledgerFile` from the ledger module, under any
 * local name or through a namespace, whose writer is not the literal `'stories'`. A writer that is not a literal cannot
 * be read, so it counts.
 */
import ts from 'typescript';

import { valueBindingsOf } from './moduleBindings.js';
import { visit } from './serviceSources.js';

/**
 * @param file - The parsed module.
 * @returns The calls, in source order. Pure.
 */
export function doorLedgerWrites(file: ts.SourceFile): readonly ts.CallExpression[] {
    const bindings = valueBindingsOf(file, (specifier) => /(?:^|\/)appendLedger(?:\.js)?$/u.test(specifier));
    const names = bindings.locals.get('ledgerFile') ?? new Set<string>();
    const calls: ts.CallExpression[] = [];

    visit(file, (node) => {
        if (!ts.isCallExpression(node)) {
            return;
        }

        const callee = node.expression;
        const named = ts.isIdentifier(callee) && names.has(callee.text);
        const member =
            ts.isPropertyAccessExpression(callee) &&
            ts.isIdentifier(callee.expression) &&
            bindings.namespaces.has(callee.expression.text) &&
            callee.name.text === 'ledgerFile';
        const writer = node.arguments.at(3);

        if (
            (named || member) &&
            !(writer !== undefined && ts.isStringLiteralLike(writer) && writer.text === 'stories')
        ) {
            calls.push(node);
        }
    });

    return calls;
}
