import ts from 'typescript';

/** The tag the kinds rule reads (docs/CODING_STANDARDS.md §11.1). */
const RENDER_TAG = '@componentKind render';

/** Module specifiers that name a component declared in this repo. */
const isRepoModule = (specifier: string): boolean =>
    specifier.startsWith('.') || specifier.startsWith('@commise/') || specifier.startsWith('@kitchensink/');

const isComponentName = (name: string): boolean => /^[A-Z]/u.test(name);

const isElement = (node: ts.Node): boolean =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node);

/**
 * The capitalised names that stand for a component declared in this repo: the names imported from a repo module, and the
 * components declared in the file. A `styled()` binding is not one: it is render by construction, and Tamagui owns it.
 *
 * Pure.
 *
 * @param sourceFile - The parsed module.
 * @returns The component names.
 */
function repoComponentNames(sourceFile: ts.SourceFile): ReadonlySet<string> {
    const names = new Set<string>();

    for (const statement of sourceFile.statements) {
        if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
            const clause = statement.importClause;

            if (clause === undefined || clause.isTypeOnly || !isRepoModule(statement.moduleSpecifier.text)) {
                continue;
            }

            if (clause.name !== undefined) {
                names.add(clause.name.text);
            }

            if (clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)) {
                clause.namedBindings.elements.forEach((element) => names.add(element.name.text));
            }
        } else if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
            names.add(statement.name.text);
        } else if (ts.isVariableStatement(statement)) {
            for (const declaration of statement.declarationList.declarations) {
                const initializer = declaration.initializer;
                const isStyled =
                    initializer !== undefined &&
                    ts.isCallExpression(initializer) &&
                    initializer.expression.getText(sourceFile) === 'styled';

                if (ts.isIdentifier(declaration.name) && !isStyled) {
                    names.add(declaration.name.text);
                }
            }
        }
    }

    return new Set([...names].filter(isComponentName));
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

/** Whether the JSX inside `root` places an element child inside one of the named repo components. */
function nestsElements(root: ts.Node, components: ReadonlySet<string>): boolean {
    let found = false;

    const visit = (node: ts.Node): void => {
        if (found) {
            return;
        }

        if (ts.isJsxElement(node)) {
            const tag = node.openingElement.tagName.getText().split('.')[0] ?? '';

            if (components.has(tag) && node.children.some(isElementChild)) {
                found = true;

                return;
            }
        }

        ts.forEachChild(node, visit);
    };

    visit(root);

    return found;
}

/** The exported component name of a top-level statement, or `undefined` when it exports none. */
function exportedNameOf(statement: ts.Statement): string | undefined {
    const exported =
        ts.canHaveModifiers(statement) &&
        (ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);

    if (!exported) {
        return undefined;
    }

    if (ts.isFunctionDeclaration(statement)) {
        return statement.name?.text;
    }

    if (ts.isVariableStatement(statement)) {
        const [declaration] = statement.declarationList.declarations;

        return declaration !== undefined && ts.isIdentifier(declaration.name) ? declaration.name.text : undefined;
    }

    return undefined;
}

/**
 * The exports of one module that are tagged `@componentKind render` and whose own body places an element child inside
 * a component declared in this repo (trigger 4 of the kinds rule). A module-local helper is its own component and is not
 * counted for the export that renders it. Tamagui, React Native, DOM and `styled()` parents do not count, and neither
 * does a string child or a bare `{children}`.
 *
 * Pure.
 *
 * @param source - The module's source text.
 * @returns The flagged export names, in source order.
 */
export function renderExportsNestingElements(source: string): readonly string[] {
    const sourceFile = ts.createSourceFile('module.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const components = repoComponentNames(sourceFile);

    return sourceFile.statements
        .filter((statement) => ts.getJSDocCommentsAndTags(statement).some((doc) => doc.getText().includes(RENDER_TAG)))
        .filter((statement) => nestsElements(statement, components))
        .flatMap((statement) => exportedNameOf(statement) ?? []);
}
