/**
 * Trigger 4 of the kinds rule (docs/CODING_STANDARDS.md §11.1): a component that "nests our components with element
 * children" is orchestration. This finds the components that do it, from source text alone. The guard in
 * `patternRegister.test.ts` joins them by name to the catalogue's render leaves and holds the result to a shrink-only
 * debt list.
 *
 * ⛔ Moving the nesting into a module-local helper is not a fix. The helper is a component of its own, reported under
 * its own name, and `leafNests` charges it to every catalogued leaf of the same module. A newly declared render leaf
 * that nests is retagged or fixed, never appended to the list.
 *
 * ⚠️ Temporary. NOPROPS PR 4 moves this check into the component-docs generator, which resolves a styled box imported
 * from another file, and deletes this module. Until then an imported `styled()` box counts as ours, which over-counts
 * `RadioList` and nothing else known.
 *
 * @module repoGuards/nestedElementChildren
 */
import ts from 'typescript';

/** Module specifiers that name code declared in this repo. */
const isRepoModule = (specifier: string): boolean =>
    specifier.startsWith('.') ||
    specifier.startsWith('@/') ||
    specifier.startsWith('@commise/') ||
    specifier.startsWith('@kitchensink/');

const isComponentName = (name: string): boolean => /^[A-Z]/u.test(name);

const isElement = (node: ts.Node): boolean =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);

/** The first argument of a `styled(Base, …)` call as text, or `undefined` when the initializer is not one. */
function styledBaseOf(initializer: ts.Expression | undefined, sourceFile: ts.SourceFile): string | undefined {
    if (
        initializer === undefined ||
        !ts.isCallExpression(initializer) ||
        initializer.expression.getText(sourceFile) !== 'styled'
    ) {
        return undefined;
    }

    return initializer.arguments.length === 0 ? '' : initializer.arguments[0].getText(sourceFile);
}

/** What the module declares at top level: the names imported from the repo, and each local name's styled base. */
interface ModuleNames {
    /** Names imported as values from a repo module. */
    readonly imported: ReadonlySet<string>;
    /** Local components that are not `styled()` bindings. */
    readonly local: ReadonlySet<string>;
    /** Each local `styled()` binding and the text of its base. */
    readonly styled: ReadonlyMap<string, string>;
}

/**
 * The value names one import brings in from a repo module: none for a type-only clause or a name, and none for a module
 * outside the repo.
 *
 * Pure.
 *
 * @param statement - An import declaration.
 * @returns The imported names.
 */
function repoImportNamesOf(statement: ts.ImportDeclaration): readonly string[] {
    const clause = statement.importClause;

    if (
        clause === undefined ||
        clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        !isRepoModule(statement.moduleSpecifier.text)
    ) {
        return [];
    }

    const bindings = clause.namedBindings;
    const defaultName = clause.name === undefined ? [] : [clause.name.text];

    if (bindings === undefined) {
        return defaultName;
    }

    if (ts.isNamespaceImport(bindings)) {
        return [...defaultName, bindings.name.text];
    }

    return [...defaultName, ...bindings.elements.filter((element) => !element.isTypeOnly).map((el) => el.name.text)];
}

/**
 * The names a top-level statement declares: each as a local component, or as a `styled()` binding with its base.
 *
 * Pure.
 *
 * @param statement - A top-level statement.
 * @param sourceFile - The parsed module.
 * @returns The local names, and the styled names with their base text.
 */
function localBindingsOf(
    statement: ts.Statement,
    sourceFile: ts.SourceFile,
): { readonly local: readonly string[]; readonly styled: readonly (readonly [string, string])[] } {
    if (ts.isFunctionDeclaration(statement)) {
        return { local: statement.name === undefined ? [] : [statement.name.text], styled: [] };
    }

    if (!ts.isVariableStatement(statement)) {
        return { local: [], styled: [] };
    }

    const named = statement.declarationList.declarations.filter(
        (declaration): declaration is ts.VariableDeclaration & { readonly name: ts.Identifier } =>
            ts.isIdentifier(declaration.name),
    );
    const bases = named.map((declaration) => [declaration, styledBaseOf(declaration.initializer, sourceFile)] as const);

    return {
        local: bases.filter(([, base]) => base === undefined).map(([declaration]) => declaration.name.text),
        styled: bases.flatMap(([declaration, base]) =>
            base === undefined ? [] : [[declaration.name.text, base] as const],
        ),
    };
}

/**
 * Reads a module's top-level names.
 *
 * Pure.
 *
 * @param sourceFile - The parsed module.
 * @returns The names the nesting test needs.
 */
function moduleNamesOf(sourceFile: ts.SourceFile): ModuleNames {
    const imported = sourceFile.statements.filter(ts.isImportDeclaration).flatMap(repoImportNamesOf);
    const bindings = sourceFile.statements.map((statement) => localBindingsOf(statement, sourceFile));

    return {
        imported: new Set(imported),
        local: new Set(bindings.flatMap((binding) => binding.local)),
        styled: new Map(bindings.flatMap((binding) => binding.styled)),
    };
}

/**
 * Whether a tag name stands for one of our components. A `styled()` binding is ours exactly when its base is ours,
 * resolved through the file's own bindings.
 *
 * Pure.
 *
 * @param name - The root of the tag name.
 * @param names - The module's top-level names.
 * @param seen - Names already followed, which ends a cycle.
 * @returns Whether the tag is ours.
 */
function isOurs(name: string, names: ModuleNames, seen: ReadonlySet<string> = new Set()): boolean {
    if (!isComponentName(name) || seen.has(name)) {
        return false;
    }

    const base = names.styled.get(name);

    if (base !== undefined) {
        return isOurs(base, names, new Set([...seen, name]));
    }

    return names.imported.has(name) || names.local.has(name);
}

/** Whether a JSX child is, or holds in an expression container, an element (a bare `{children}` is neither). */
function isElementChild(child: ts.JsxChild): boolean {
    if (isElement(child)) {
        return true;
    }

    if (!ts.isJsxExpression(child) || child.expression === undefined) {
        return false;
    }

    let found = false;

    const visit = (node: ts.Node): void => {
        if (isElement(node)) {
            found = true;
        } else {
            ts.forEachChild(node, visit);
        }
    };

    visit(child.expression);

    return found;
}

/** Whether the JSX inside `root` places an element child inside one of our components. */
function nestsElements(root: ts.Node, names: ModuleNames): boolean {
    let found = false;

    const visit = (node: ts.Node): void => {
        if (found) {
            return;
        }

        if (ts.isJsxElement(node)) {
            const tag = node.openingElement.tagName.getText().split('.')[0] ?? '';

            if (isOurs(tag, names) && node.children.some(isElementChild)) {
                found = true;

                return;
            }
        }

        ts.forEachChild(node, visit);
    };

    visit(root);

    return found;
}

/** The capitalised components a top-level statement declares whose own body nests, never a `styled()` binding. */
function nestingComponentNames(
    statement: ts.Statement,
    sourceFile: ts.SourceFile,
    names: ModuleNames,
): readonly string[] {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
        return isComponentName(statement.name.text) && nestsElements(statement, names) ? [statement.name.text] : [];
    }

    if (!ts.isVariableStatement(statement)) {
        return [];
    }

    return statement.declarationList.declarations.flatMap((declaration) =>
        ts.isIdentifier(declaration.name) &&
        isComponentName(declaration.name.text) &&
        styledBaseOf(declaration.initializer, sourceFile) === undefined &&
        nestsElements(declaration, names)
            ? [declaration.name.text]
            : [],
    );
}

/**
 * The components of one module whose own body places an element child inside one of our components, whatever their
 * export form and whatever kind they declare. A parent counts when it is imported from the repo or declared in the
 * file; a Tamagui, React Native or DOM parent does not, nor does a string child or a bare `{children}`.
 *
 * Pure.
 *
 * @param source - The module's source text.
 * @returns The component names, in source order.
 */
export function componentsNestingElements(source: string): readonly string[] {
    const sourceFile = ts.createSourceFile('module.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const names = moduleNamesOf(sourceFile);

    return sourceFile.statements.flatMap((statement) => nestingComponentNames(statement, sourceFile, names));
}

/**
 * Whether a catalogued leaf counts as nesting. It does when its own body nests, and also when the module holds a
 * nesting component the catalogue does not list: the catalogue lists exported components only, so that is a
 * module-local helper the leaf can render, and it is charged to the leaf.
 *
 * Pure.
 *
 * @param source - The module's source text.
 * @param leafName - The catalogued leaf's component name.
 * @param cataloguedNames - Every catalogued component name declared in this module.
 * @returns Whether the leaf nests, directly or through a local helper.
 */
export function leafNests(source: string, leafName: string, cataloguedNames: ReadonlySet<string>): boolean {
    return componentsNestingElements(source).some((name) => name === leafName || !cataloguedNames.has(name));
}
