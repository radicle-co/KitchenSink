/**
 * Finds the database names a LOCAL e2e tier uses, and the names of the queues, buckets and tables it creates, that do
 * not come from this run's token.
 *
 * A database is named at a `database` or `databaseName` property and in a `CREATE DATABASE` statement. A queue, bucket
 * or table is named in the input of the SDK command that creates it. The value there is
 * followed back through constants, object maps, arrays, loop variables, default parameters and the arguments of calls,
 * within a file and, for an exported declaration, across the tier's files.
 *
 * ⛔ It fails CLOSED: an expression it cannot follow is reported by its text. A value passes only when it comes from
 * the run-name helpers, from an import outside the tier, or from the `database` of a handle, whose own name was checked
 * where the handle was built.
 *
 * ⚠️ Variables are matched by name, not by scope, so two same-named variables in one file are read as one.
 */
import ts from 'typescript';

import { parseSource } from './roleSplitSources.js';
import { collect } from './serviceSources.js';

/** A name that is not this run's, and the file that states it. */
export interface FixedDatabaseName {
    readonly path: string;
    readonly name: string;
}

/** Every server has the maintenance database, and no suite creates it. */
const MAINTENANCE_DATABASE = 'postgres';

/** The properties that name a database. */
const NAME_PROPERTY = /^(?:database|databaseName)$/u;

/** The harness functions whose value carries the run's token. */
const RUN_NAME_HELPERS: ReadonlySet<string> = new Set([
    'runDatabaseName',
    'runUniqueName',
    'runResourceName',
    'runToken',
]);

/** The SDK commands that create something on LocalStack: the input that names it, and the service it lives on. */
export const CREATE_COMMANDS: ReadonlyMap<string, { readonly input: string; readonly service: string }> = new Map([
    ['CreateQueueCommand', { input: 'QueueName', service: 'sqs' }],
    ['CreateBucketCommand', { input: 'Bucket', service: 's3' }],
    ['CreateTableCommand', { input: 'TableName', service: 'dynamodb' }],
]);

/** The calls whose value holds only what their arguments hold. */
const PASS_THROUGH = /^(?:pg\.escapeIdentifier|Object\.values)$/u;

/** The statement and, when it is literal, the name. */
const CREATE_DATABASE = /\bcreate\s+database\b\s*"?([a-z0-9_]*)/iu;

/** The statement with a format placeholder for the name. */
const FORMATTED_NAME = /\bcreate\s+database\s+"?%/iu;

/** Whether a declaration's own statement carries `export`. Pure. */
const isExported = (node: ts.Declaration): boolean =>
    (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

/** Whether `node` calls a run-name helper. Pure. */
const isRunNameCall = (node: ts.Node): boolean =>
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && RUN_NAME_HELPERS.has(node.expression.text);

/** `node` without the wrappers that do not change its value. Pure. */
function unwrapped(node: ts.Expression): ts.Expression {
    return ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node) ||
        ts.isParenthesizedExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isSpreadElement(node)
        ? unwrapped(node.expression)
        : node;
}

/** What the callers in `files` pass for `parameter`. Pure. */
function argumentsFor(parameter: ts.ParameterDeclaration, files: readonly ts.SourceFile[]): readonly ts.Expression[] {
    const owner = parameter.parent;
    const named = ts.isFunctionDeclaration(owner) ? owner : owner.parent;

    if (!(ts.isFunctionDeclaration(named) || ts.isVariableDeclaration(named)) || named.name === undefined) {
        return [];
    }

    const callee = named.name.getText();
    const index = owner.parameters.indexOf(parameter);

    return files
        .filter((file) => isExported(named) || file === parameter.getSourceFile())
        .flatMap((file) => collect(file, ts.isCallExpression))
        .filter((call) => call.expression.getText() === callee)
        .flatMap((call) => call.arguments[index] ?? []);
}

/** The import that brings `name` into its file. Pure. */
const importOf = (name: ts.Identifier): ts.ImportSpecifier | undefined =>
    collect(name.getSourceFile(), ts.isImportSpecifier).find((each) => each.name.text === name.text);

/**
 * The variables `name` can stand for: those of its own file, and those of the tier's other files when it is imported,
 * under the name it was exported by.
 *
 * @param name - The identifier.
 * @param files - The tier's files.
 * @returns The declarations. Pure.
 */
function variablesFor(name: ts.Identifier, files: readonly ts.SourceFile[]): readonly ts.VariableDeclaration[] {
    const specifier = importOf(name);
    const exported = (specifier?.propertyName ?? specifier?.name)?.text;

    return files.flatMap((file) => {
        const local =
            file === name.getSourceFile()
                ? [name.text]
                : [
                      exported,
                      ...collect(file, ts.isExportSpecifier)
                          .filter((each) => each.name.text === exported)
                          .map((each) => (each.propertyName ?? each.name).text),
                  ];

        return collect(file, ts.isVariableDeclaration).filter((each) => local.includes(each.name.getText()));
    });
}

/** What a variable holds: its initialiser, the list its loop walks, and what its file assigns to it later. Pure. */
function valuesOfVariable(variable: ts.VariableDeclaration): readonly ts.Expression[] {
    const loop = variable.parent.parent;
    const first = ts.isForOfStatement(loop) ? loop.expression : variable.initializer;
    const later = collect(variable.getSourceFile(), ts.isBinaryExpression)
        .filter(({ operatorToken }) => operatorToken.kind === ts.SyntaxKind.EqualsToken)
        .filter(({ left }) => left.getText() === variable.name.getText())
        .map(({ right }) => right);

    return first === undefined ? later : [first, ...later];
}

/**
 * The values `name` can hold: none when it is an import from outside the tier or the destructured `database` of a
 * handle, and `undefined` when one of its declarations has no value this can follow, such as a parameter no visible
 * call fills.
 *
 * @param name - The identifier.
 * @param files - The tier's files.
 * @returns The expressions. Pure.
 */
function valuesOf(name: ts.Identifier, files: readonly ts.SourceFile[]): readonly ts.Expression[] | undefined {
    const own = name.getSourceFile();
    const declared = [
        ...variablesFor(name, files).map(valuesOfVariable),
        ...collect(own, ts.isParameter)
            .filter((each) => each.name.getText() === name.text)
            .filter(({ parent }) => parent.pos <= name.pos && name.end <= parent.end)
            .map((each) => [
                ...(each.initializer === undefined ? [] : [each.initializer]),
                ...argumentsFor(each, files),
            ]),
    ];

    if (declared.length > 0) {
        return declared.some((values) => values.length === 0) ? undefined : declared.flat();
    }

    const checkedElsewhere =
        importOf(name) !== undefined ||
        collect(own, ts.isBindingElement).some(
            (each) =>
                each.name.getText() === name.text && NAME_PROPERTY.test((each.propertyName ?? each.name).getText()),
        );

    return checkedElsewhere ? [] : undefined;
}

/** The expressions in `file` that name what an SDK command creates, or its whole input when that states no name. Pure. */
function resourcesCreatedIn(file: ts.SourceFile): readonly ts.Expression[] {
    return collect(file, ts.isNewExpression).flatMap((command) => {
        const property = CREATE_COMMANDS.get(command.expression.getText())?.input;
        const input = command.arguments?.[0];

        if (property === undefined || input === undefined) {
            return [];
        }

        const named = ts.isObjectLiteralExpression(input)
            ? input.properties.find((each) => each.name?.getText() === property)
            : undefined;

        if (named !== undefined && ts.isPropertyAssignment(named)) {
            return [named.initializer];
        }

        return [named !== undefined && ts.isShorthandPropertyAssignment(named) ? named.name : input];
    });
}

/** The expressions in `file` that name a database or a created resource, and the names a statement spells out. Pure. */
function namesUsedIn(file: ts.SourceFile): readonly (ts.Expression | string)[] {
    const statements = collect(file, ts.isStringLiteralLike).flatMap((literal): readonly (ts.Expression | string)[] => {
        const statement = CREATE_DATABASE.exec(literal.text);

        if (statement === null) {
            return [];
        }

        if (statement[1] !== '') {
            return [statement[1]];
        }

        if (ts.isBinaryExpression(literal.parent)) {
            return [literal.parent.right];
        }

        // Assembled some other way, so its name cannot be read here. A sentence that only mentions the statement passes.
        return FORMATTED_NAME.test(literal.text) || ts.isArrayLiteralExpression(literal.parent) ? [literal.text] : [];
    });
    const templates = collect(file, ts.isTemplateExpression).flatMap((template) => {
        const texts = [template.head, ...template.templateSpans.map(({ literal }) => literal)];

        return template.templateSpans.flatMap((span, index): readonly (ts.Expression | string)[] => {
            const statement = CREATE_DATABASE.exec(texts[index].text);

            if (statement === null) {
                return [];
            }

            return [statement[1] === '' ? span.expression : statement[1]];
        });
    });

    return [
        ...collect(file, ts.isPropertyAssignment)
            .filter(({ name }) => NAME_PROPERTY.test(name.getText()))
            .map(({ initializer }) => initializer),
        ...collect(file, ts.isShorthandPropertyAssignment)
            .filter(({ name }) => NAME_PROPERTY.test(name.text))
            .map(({ name }) => name),
        ...statements,
        ...templates,
        ...resourcesCreatedIn(file),
    ];
}

/**
 * The database, queue, bucket and table names in a tier that do not come from its run's token.
 *
 * @param sources - The tier's files: repo-relative path to source text.
 * @returns Each name once per file that states it. Pure.
 */
export function fixedDatabaseNames(sources: ReadonlyMap<string, string>): readonly FixedDatabaseName[] {
    const files = [...sources].map(([path, text]) => parseSource(path, text));

    /** The expressions `node` takes its value from, or `undefined` when it cannot be followed. */
    const origins = (node: ts.Expression): readonly ts.Expression[] | undefined => {
        if (isRunNameCall(node)) {
            return [];
        }

        if (ts.isIdentifier(node)) {
            return valuesOf(node, files);
        }

        if (ts.isArrayLiteralExpression(node)) {
            return node.elements;
        }

        if (ts.isObjectLiteralExpression(node)) {
            const members = node.properties.filter(ts.isPropertyAssignment);

            return members.length === node.properties.length
                ? members.map(({ initializer }) => initializer)
                : undefined;
        }

        if (ts.isConditionalExpression(node)) {
            return [node.whenTrue, node.whenFalse];
        }

        if (ts.isBinaryExpression(node)) {
            return [node.left, node.right];
        }

        if (ts.isCallExpression(node)) {
            return PASS_THROUGH.test(node.expression.getText()) ? node.arguments : undefined;
        }

        if (ts.isPropertyAccessExpression(node)) {
            return NAME_PROPERTY.test(node.name.text) ? [] : memberOf(node);
        }

        return undefined;
    };

    /** The value of `map.key`, where the tier declares `map` as an object literal. */
    const memberOf = (node: ts.PropertyAccessExpression): readonly ts.Expression[] | undefined => {
        const maps = ts.isIdentifier(node.expression) ? (valuesOf(node.expression, files) ?? []) : [];
        const members = maps
            .map(unwrapped)
            .filter(ts.isObjectLiteralExpression)
            .flatMap((map) => map.properties.filter(ts.isPropertyAssignment))
            .filter((each) => each.name.getText() === node.name.text);

        return members.length === 0 ? undefined : members.map(({ initializer }) => initializer);
    };

    /** Whether a run-name helper feeds a placeholder of `template`, which makes the whole name the run's. */
    const carriesToken = (template: ts.TemplateExpression): boolean =>
        template.templateSpans.some(({ expression }) =>
            [expression, ...(ts.isIdentifier(expression) ? (valuesOf(expression, files) ?? []) : [])].some((each) =>
                isRunNameCall(each),
            ),
        );

    const fixedIn = (expression: ts.Expression, seen: Set<ts.Node>): readonly FixedDatabaseName[] => {
        const node = unwrapped(expression);
        const path = node.getSourceFile().fileName;

        if (seen.has(node)) {
            return [];
        }

        seen.add(node);

        if (ts.isStringLiteralLike(node)) {
            return node.text === MAINTENANCE_DATABASE ? [] : [{ path, name: node.text }];
        }

        if (ts.isTemplateExpression(node)) {
            return carriesToken(node) ? [] : [{ path, name: node.getText() }];
        }

        return origins(node)?.flatMap((each) => fixedIn(each, seen)) ?? [{ path, name: node.getText() }];
    };

    const found = files.flatMap((file) =>
        namesUsedIn(file).flatMap((used) =>
            typeof used === 'string' ? [{ path: file.fileName, name: used }] : fixedIn(used, new Set()),
        ),
    );

    return [...new Map(found.map((each) => [`${each.path}:${each.name}`, each])).values()];
}
