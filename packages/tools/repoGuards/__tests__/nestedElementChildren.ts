/**
 * Trigger 4 of the kinds rule (docs/CODING_STANDARDS.md §11.1): a component that "nests our components with element
 * children" is orchestration. This finds the components that do it, from source text alone. The guard in
 * `patternRegister.test.ts` joins them by name to the catalogue's render leaves and holds the result to a shrink-only
 * debt list.
 *
 * ⛔ Moving the nesting into a module-local helper is not a fix: the helper is a component of its own and is reported
 * under its own name. A newly declared render leaf that nests is retagged or fixed, never appended to the list.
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

/** The first argument of a `styled(Base, …)` call as a name, or `undefined` when the initializer is not one. */
function styledBaseOf(initializer: ts.Expression | undefined, sourceFile: ts.SourceFile): string | undefined {
    if (
        initializer === undefined ||
        !ts.isCallExpression(initializer) ||
        initializer.expression.getText(sourceFile) !== 'styled'
    ) {
        return undefined;
    }

    return initializer.arguments[0]?.getText(sourceFile) ?? '';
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
 * Reads a module's top-level names.
 *
 * Pure.
 *
 * @param sourceFile - The parsed module.
 * @returns The names the nesting test needs.
 */
function moduleNamesOf(sourceFile: ts.SourceFile): ModuleNames {
    const imported = new Set<string>();
    const local = new Set<string>();
    const styled = new Map<string, string>();

    for (const statement of sourceFile.statements) {
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
            const clause = statement.importClause;

            if (clause === undefined || clause.isTypeOnly || !isRepoModule(statement.moduleSpecifier.text)) {
                continue;
            }

            if (clause.name !== undefined) {
                imported.add(clause.name.text);
            }

            const bindings = clause.namedBindings;

            if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
                imported.add(bindings.name.text);
            } else if (bindings !== undefined) {
                bindings.elements
                    .filter((element) => !element.isTypeOnly)
                    .forEach((element) => imported.add(element.name.text));
            }
        } else if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
            local.add(statement.name.text);
        } else if (ts.isVariableStatement(statement)) {
            for (const declaration of statement.declarationList.declarations) {
                if (!ts.isIdentifier(declaration.name)) {
                    continue;
                }

                const base = styledBaseOf(declaration.initializer, sourceFile);

                if (base === undefined) {
                    local.add(declaration.name.text);
                } else {
                    styled.set(declaration.name.text, base);
                }
            }
        }
    }

    return { imported, local, styled };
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

/** The capitalised names a top-level statement declares as components, never a `styled()` binding. */
function declaredComponentNames(statement: ts.Statement, sourceFile: ts.SourceFile): readonly string[] {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
        return isComponentName(statement.name.text) ? [statement.name.text] : [];
    }

    if (!ts.isVariableStatement(statement)) {
        return [];
    }

    return statement.declarationList.declarations.flatMap((declaration) =>
        ts.isIdentifier(declaration.name) &&
        isComponentName(declaration.name.text) &&
        styledBaseOf(declaration.initializer, sourceFile) === undefined
            ? [declaration.name.text]
            : [],
    );
}

/**
 * The components of one module whose own body places an element child inside one of our components, whatever their
 * export form and whatever kind they declare. A parent counts when it is imported from the repo or declared in the
 * file;
 * a Tamagui, React Native or DOM parent does not, nor does a string child or a bare `{children}`.
 *
 * Pure.
 *
 * @param source - The module's source text.
 * @returns The component names, in source order.
 */
export function componentsNestingElements(source: string): readonly string[] {
    const sourceFile = ts.createSourceFile('module.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const names = moduleNamesOf(sourceFile);

    return sourceFile.statements
        .filter((statement) => nestsElements(statement, names))
        .flatMap((statement) => declaredComponentNames(statement, sourceFile));
}
