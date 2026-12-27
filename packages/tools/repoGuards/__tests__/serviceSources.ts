/**
 * Service DISCOVERY + TypeScript-AST reading for the repo-wide guards.
 *
 * ## Why this is a module and not copied into each guard
 *
 * Two repo-wide guard suites (`serviceSecurityInvariants.test.ts` and
 * `serviceInfraWiringInvariants.test.ts`) constrain services that DO NOT EXIST YET, and both depend on the
 * same property to do it: the service list is DISCOVERED from each service's own `package.json`, never
 * enumerated. That property is the whole point — a new service is covered the day its manifest lands and cannot
 * opt out by not being mentioned.
 *
 * Which makes a second copy of the discovery walk the one duplication that actually matters here. If the copies
 * drift — one gains a filter, one changes the manifest glob — a guard silently stops discovering a service and
 * passes vacuously forever, which is precisely the failure mode a guard is supposed to prevent rather than
 * exhibit. One authoritative walk, one reason to change.
 *
 * ## Why the TypeScript PARSER and not grep
 *
 * Several invariants are about things that also appear in PROSE — `trust proxy` is discussed at length in a
 * docstring explaining why it is never set; `sql.raw` is named in the ESLint rule's own message; a queue's
 * missing grant is explained in the comment above the grant that is missing. A textual gate reports its own
 * rationale as a violation, and a gate that fires on its own rationale gets deleted. Parsing means comments are
 * comments and string literals are string literals.
 *
 * Everything here is MECHANISM. The invariants themselves live in the guard suites, as pure predicates over
 * {@link DiscoveredService}, so each can be fired at a deliberately-violating fake.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { localsOf, valueBindingsOf, type ModuleBindings } from './moduleBindings.js';

/** Repo root — this file sits at `packages/tools/repoGuards/__tests__`, so the root is four levels up. */
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/** Where the deployable services live. */
export const SERVICES_ROOT = 'packages/services';

/**
 * The handler entry every ADR-0022 schema-migration runner in this repository is bundled at.
 *
 * ⚠️ It is a string VALUE, which is what makes it a usable marker: a comment naming the handler, or a
 * docstring explaining the barrier, cannot satisfy a check that reads the AST for this literal. Two guards
 * ask "does this stack deploy a migration runner?" — `dbTouchingStackBarrier.test.ts` (does the schema have one apply path?) and
 * `perPrDatabaseDropDoors.test.ts` (does it publish a drop door?) — so the answer is defined once here
 * rather than copied into each.
 */
export const MIGRATION_RUNNER_HANDLER = 'lambdas/migrate/handler.handler';

/** One source file, as the predicates see it. */
export interface SourceFile {
    /** Repo-relative (or fixture) path. */
    readonly file: string;
    /** The file's text. */
    readonly contents: string;
}

/** A service as the gates see it: its directory name plus every TypeScript source under it. */
export interface DiscoveredService {
    /** Directory name under `packages/services/` (or the fake's name). */
    readonly name: string;
    /** Package name from the manifest. */
    readonly packageName: string;
    /**
     * Every `.ts` source in the service, tests included.
     *
     * Deliberately `.ts` ONLY, even though the tree also tracks `.mjs`/`.js` (each service's `esbuild.mjs`, the
     * k6 load scripts under `tests/load/`). Widening this set would silently change what every existing gate
     * examines — a k6 script writing a header name would become a security finding — so a gate needing a
     * non-TypeScript file asks for it by name via {@link readServiceFile} instead.
     */
    readonly sources: readonly SourceFile[];
}

/**
 * Every tracked file under a repo-relative directory that is ALSO present in the working tree.
 *
 * `git ls-files` rather than a directory walk, so gitignored build output (`dist/`, `cdk.out/`, `.turbo/`)
 * can never contribute a finding — the trap documented at length in the code-quality toolchain's boundaries
 * ratchet, where a stray `cdk synth` invented three phantom violations. The `existsSync` filter is not redundant:
 * `ls-files` reports the INDEX, which disagrees with the working tree during an unstaged deletion or a half-finished
 * rebase, and a gate that throws in those states fails for reasons unrelated to what it checks.
 *
 * @param relativeDir - Repo-relative directory to list.
 * @returns Repo-relative paths of the tracked, on-disk files.
 * @sideEffect Shells out to git and stats the working tree.
 */
export function trackedFiles(relativeDir: string): readonly string[] {
    return execFileSync('git', ['ls-files', '--', relativeDir], {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: 1024 * 1024 * 64,
    })
        .split('\n')
        .filter((file) => file.length > 0 && existsSync(path.join(repoRoot, file)));
}

/**
 * Every path matching the given git pathspecs that is present in the working tree — committed or NOT.
 *
 * ⚠️ The `--others --exclude-standard` half is load-bearing. Plain `git ls-files` reports the INDEX, so a
 * file that exists on disk but has never been committed is invisible to a guard built on it — and that is
 * exactly the window in which someone is still writing it. Measured: a guard test shipped with a TSDoc link
 * at a symbol it never imported, passed the full suite while untracked, and failed on the run immediately
 * after its first commit. `--exclude-standard` keeps `.gitignore` honoured so build output stays out, and
 * the result is de-duplicated so a future flag change cannot silently double-analyse a file.
 *
 * Use this when a guard should cover work in progress. Use {@link trackedFiles} only when the INDEX is
 * genuinely the subject.
 *
 * @param pathspecs - Git pathspecs to list.
 * @param root - The repository to list; the real tree unless a test supplies a throwaway one.
 * @returns Repo-relative paths of files present on disk, `node_modules` excluded, each once.
 * @sideEffect Shells out to git and stats the working tree.
 */
export function presentFiles(pathspecs: readonly string[], root: string = repoRoot): readonly string[] {
    const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...pathspecs], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 1 << 28,
    }).split('\n');

    return [
        ...new Set(
            listed.filter(
                (file) => file.length > 0 && !file.includes('node_modules/') && existsSync(path.join(root, file)),
            ),
        ),
    ];
}

/**
 * Discover every deployable service and read its sources.
 *
 * @returns One entry per `packages/services/*` directory carrying a manifest.
 * @sideEffect Reads the services tree.
 */
export function discoverServices(): readonly DiscoveredService[] {
    const services: DiscoveredService[] = [];

    for (const entry of readdirSync(path.join(repoRoot, SERVICES_ROOT), { withFileTypes: true })) {
        const manifestPath = path.posix.join(SERVICES_ROOT, entry.name, 'package.json');

        if (!entry.isDirectory() || !existsSync(path.join(repoRoot, manifestPath))) {
            continue;
        }

        const manifest = JSON.parse(readFileSync(path.join(repoRoot, manifestPath), 'utf8')) as { name?: string };
        const sources = trackedFiles(path.posix.join(SERVICES_ROOT, entry.name))
            .filter((file) => file.endsWith('.ts'))
            .map((file) => ({ file, contents: readFileSync(path.join(repoRoot, file), 'utf8') }));

        services.push({ name: entry.name, packageName: manifest.name ?? entry.name, sources });
    }

    return services;
}

/**
 * Whether a `packages/services/*` directory is the one serving a registered shared-listener service (`food`,
 * `identity`, `recipe`): the directory is the service's own name, or that name with `-service` after it. The one rule,
 * so guards keyed on the ALB registry's names (`EDGE_POLICY`) find the same directory. Pure.
 *
 * @param directory - A directory name under `packages/services/`.
 * @param service - A registered service name.
 * @returns `true` when the directory serves the service.
 */
export function isServiceDirectoryOf(directory: string, service: string): boolean {
    return directory === service || directory === `${service}-service`;
}

/**
 * Read one non-TypeScript file out of a service directory (a bundler config, a manifest).
 *
 * Returns `undefined` rather than throwing when the file is absent: "this service has no bundler config" is a
 * legitimate state a gate must be able to branch on, not an error.
 *
 * @param serviceName - Directory name under `packages/services/`.
 * @param relativePath - Path within the service directory.
 * @returns The file's text, or `undefined` when it does not exist.
 * @sideEffect Reads the working tree.
 */
export function readServiceFile(serviceName: string, relativePath: string): string | undefined {
    const absolute = path.join(repoRoot, SERVICES_ROOT, serviceName, relativePath);

    return existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined;
}

/**
 * Walk every node of a parsed source file, or of any subtree within one.
 *
 * ⚠️ `ts.Node` rather than `ts.SourceFile`, so a gate can re-walk a node it already found — asking "does
 * THIS expression read the construct tree" without re-parsing the file and hunting for it again. Widening a
 * parameter is safe for every existing caller, all of which pass a whole file.
 *
 * @param root - The parsed file, or a node within one.
 * @param callback - Invoked once per node, pre-order.
 */
export function visit(root: ts.Node, callback: (node: ts.Node) => void): void {
    const walk = (node: ts.Node): void => {
        callback(node);
        ts.forEachChild(node, walk);
    };

    walk(root);
}

/**
 * Every descendant of `node` (inclusive) satisfying `predicate`.
 *
 * Overloaded so a TYPE-GUARD predicate narrows the result. The alternative was the call site casting
 * `ts.Node[]` to the type it had just filtered for, and that cast was UNSOUND — `tsc` rejected
 * `as readonly ts.SignatureDeclaration[]` outright (TS2352, "neither type sufficiently overlaps") the moment
 * this file entered a typecheck project. A cast the compiler refuses is a claim nothing verifies; the guard
 * carries the same information and is checked.
 */
export function collect<T extends ts.Node>(node: ts.Node, predicate: (candidate: ts.Node) => candidate is T): T[];
export function collect(node: ts.Node, predicate: (candidate: ts.Node) => boolean): ts.Node[];

export function collect(node: ts.Node, predicate: (candidate: ts.Node) => boolean): ts.Node[] {
    const hits: ts.Node[] = [];

    visit(node, (candidate) => {
        if (predicate(candidate)) {
            hits.push(candidate);
        }
    });

    return hits;
}

/**
 * Parse one file.
 *
 * `ScriptKind.TS` regardless of extension: the only non-TypeScript files any gate parses are the `esbuild.mjs`
 * bundler configs, which are plain ESM that the TypeScript parser reads without complaint.
 *
 * @param source - The file to parse.
 * @returns The parsed source file.
 */
export function parse({ file, contents }: SourceFile): ts.SourceFile {
    return ts.createSourceFile(file, contents, ts.ScriptTarget.Latest, /* setParentNodes */ false, ts.ScriptKind.TS);
}

/**
 * Every string-literal VALUE in a file (never a comment, never an identifier).
 *
 * @param source - The file to read.
 * @returns The literal texts, in source order.
 */
export function stringLiterals(source: SourceFile): readonly string[] {
    const literals: string[] = [];

    visit(parse(source), (node) => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            literals.push(node.text);
        }
    });

    return literals;
}

/**
 * Every module specifier a file imports / exports-from / requires.
 *
 * @param source - The file to read.
 * @returns The specifier texts, in source order.
 */
export function moduleSpecifiers(source: SourceFile): readonly string[] {
    const specifiers: string[] = [];

    visit(parse(source), (node) => {
        if (
            (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
            node.moduleSpecifier !== undefined &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            specifiers.push(node.moduleSpecifier.text);
        }

        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
            const [first] = node.arguments;

            if (first !== undefined && ts.isStringLiteral(first)) {
                specifiers.push(first.text);
            }
        }
    });

    return specifiers;
}

/**
 * Whether a file is a test/fixture rather than production source.
 *
 * `__mocks__` is included deliberately, and is the ONE difference from the copy this was extracted from
 * (`serviceSecurityInvariants.test.ts` listed `__tests__`, `__fixtures__`, `tests`). It is inert today —
 * `git ls-files` finds no `__mocks__` directory anywhere under `packages/services` — and a mock is test code by
 * any reading, so the alternative would be a gate that treats a hand-written mock as production source. Recorded
 * here rather than left as an unexplained widening, since the effect of adding a name is to EXCLUDE more files
 * from the gates that filter test code.
 *
 * @param file - Repo-relative path.
 * @returns `true` for anything under a test/fixture directory or named as a spec.
 */
export function isTestFile(file: string): boolean {
    return /(^|\/)(__tests__|__fixtures__|__mocks__|tests)\//u.test(file) || /\.(test|spec)\.ts$/u.test(file);
}

/**
 * Whether a file is a UNIT test: under a `__tests__/` directory or named `*.test.{ts,tsx,js,jsx,mts,mjs,cts,cjs}`.
 *
 * A DIFFERENT scope from {@link isTestFile} — unit tests only, of any JS/TS extension: it keeps `tests/`, `__fixtures__/`
 * and Playwright specs IN scope, because
 * the guards that use it police tooling that lives there (`tests/e2e/utils/testUser.ts` is exactly what
 * `runtimeUserCreation` must read). The two alternatives are two expressions rather than one `a|b$` pattern, whose
 * anchoring reads as if it bound the whole alternation.
 *
 * @param file - Repo-relative path.
 * @returns `true` for a unit test file.
 */
export function isUnitTestFile(file: string): boolean {
    return /(?:^|\/)__tests__\//u.test(file) || /\.test\.[cm]?[jt]sx?$/u.test(file);
}

/**
 * Whether a file is a service's CDK infrastructure (as opposed to its runtime source).
 *
 * @param file - Repo-relative path.
 * @returns `true` for anything under the service's `infra/` directory.
 */
export function isInfraFile(file: string): boolean {
    return /(^|\/)infra\//u.test(file);
}

/**
 * The property assignments of an object literal, keyed by property name.
 *
 * Shorthand (`{ stage }`) and computed keys are skipped: a gate that needs a literal VALUE cannot resolve
 * either without type-level dataflow, and silently treating a shorthand as absent is the honest answer.
 *
 * @param node - The object literal.
 * @returns Name → initializer expression.
 */
export function objectProperties(node: ts.ObjectLiteralExpression): ReadonlyMap<string, ts.Expression> {
    const properties = new Map<string, ts.Expression>();

    for (const property of node.properties) {
        // ⛔ SHORTHAND COUNTS. `{ logger }` is a `ShorthandPropertyAssignment`, not a `PropertyAssignment`,
        // and skipping it made every gate built on this helper silently blind to a property written that
        // way — `serviceLoggingInvariants`' L1 reported identity's correctly-wired `NestFactory.create`
        // as unwired for exactly that reason. The value is the identifier itself, which is what the
        // expanded form `{ logger: logger }` would have produced anyway.
        if (ts.isShorthandPropertyAssignment(property)) {
            properties.set(property.name.text, property.name);

            continue;
        }

        if (!ts.isPropertyAssignment(property)) {
            continue;
        }

        const name = ts.isIdentifier(property.name)
            ? property.name.text
            : ts.isStringLiteral(property.name)
              ? property.name.text
              : undefined;

        if (name !== undefined) {
            properties.set(name, property.initializer);
        }
    }

    return properties;
}

/**
 * The text of an expression when it is a plain string literal, else `undefined`.
 *
 * @param node - The expression to read.
 * @returns The literal text, or `undefined` for anything computed.
 */
export function literalText(node: ts.Expression | undefined): string | undefined {
    if (node === undefined) {
        return undefined;
    }

    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined;
}

/**
 * The module a node names, for every way a module is pulled in: `import … from`, `export … from`, `require(…)`
 * and `import(…)`. Pure.
 *
 * @param node - Any node.
 * @returns The specifier, or `undefined` when the node pulls in no module.
 */
export function moduleNamedBy(node: ts.Node): string | undefined {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
        return literalText(node.moduleSpecifier);
    }

    if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
        return literalText(node.arguments[0]);
    }

    return undefined;
}

/** The package whose `jsonBodyHttpSetup` always calls `enableCors`. */
const SHARED_SETUP_PACKAGE = '@kitchensink/nest-http-setup';

/**
 * Whether a node is a call of the shared package's `jsonBodyHttpSetup`: a call of a name imported from it, under any
 * local name, or of the export through a namespace import. A name that is not imported from the package is not. Pure.
 *
 * @param node - The node.
 * @param bindings - The file's value imports of the shared package.
 * @returns `true` for such a call.
 */
function callsSharedSetup(node: ts.Node, bindings: ModuleBindings): boolean {
    if (!ts.isCallExpression(node)) {
        return false;
    }

    const callee = node.expression;

    if (ts.isIdentifier(callee)) {
        return localsOf(bindings, 'jsonBodyHttpSetup').has(callee.text);
    }

    return (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === 'jsonBodyHttpSetup' &&
        ts.isIdentifier(callee.expression) &&
        bindings.namespaces.has(callee.expression.text)
    );
}

/**
 * Whether a source turns CORS on by any route Nest or Express offers: `app.enableCors(…)`,
 * `NestFactory.create(…, { cors: … })`, an import of the `cors` middleware, or a call to `jsonBodyHttpSetup(…)`
 * (`@kitchensink/nest-http-setup`, resolved through the import binding, so a renamed or namespace import is found and a
 * local function of the same name is not), whose `configure` always calls `enableCors` — so a service built on it
 * carries no `.enableCors(` of its own. Read through the parser, so a comment
 * or a string that names `enableCors` is not a call. The one authority for this question: the bearer-only guard and
 * the deploy smoke-depth guard (`packages/infra/global`) both ask it. Pure.
 *
 * @param source - The file to read.
 * @returns `true` when the file enables CORS.
 */
export function enablesCors(source: SourceFile): boolean {
    const parsed = parse(source);
    const setupBindings = valueBindingsOf(parsed, (specifier) => specifier === SHARED_SETUP_PACKAGE);
    let enables = false;

    visit(parsed, (node) => {
        if (moduleNamedBy(node) === 'cors') {
            enables = true;
        }

        if (callsSharedSetup(node, setupBindings)) {
            enables = true;
        }

        if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
            return;
        }

        if (node.expression.name.text === 'enableCors') {
            enables = true;
        }

        // `create`'s options object, and only there: `{ cors: true }` anywhere else is just an object.
        if (node.expression.name.text === 'create') {
            for (const argument of node.arguments) {
                if (
                    ts.isObjectLiteralExpression(argument) &&
                    argument.properties.some(
                        (property) =>
                            property.name !== undefined &&
                            ts.isIdentifier(property.name) &&
                            property.name.text === 'cors',
                    )
                ) {
                    enables = true;
                }
            }
        }
    });

    return enables;
}

/**
 * A dotted source-text rendering of a reference expression (`deletionQueue`, `this.archiveQueue`,
 * `lambda.Function`).
 *
 * Hand-written rather than `node.getText()`, which needs `setParentNodes` and the original source: the parse
 * above deliberately omits parent pointers (they roughly double parse cost across ~1,500 files). Only the
 * reference forms CDK code is ever written in are supported; anything else is `undefined`, which every caller
 * treats as "cannot attribute", never as "no match".
 *
 * @param node - The expression to render.
 * @returns The dotted text, or `undefined` when the expression is not a plain reference chain.
 */
export function referenceText(node: ts.Expression): string | undefined {
    if (ts.isIdentifier(node)) {
        return node.text;
    }

    if (node.kind === ts.SyntaxKind.ThisKeyword) {
        return 'this';
    }

    if (ts.isPropertyAccessExpression(node)) {
        const target = referenceText(node.expression);

        return target === undefined ? undefined : `${target}.${node.name.text}`;
    }

    return undefined;
}

/** The HTTP method decorators Nest routes by. */
const ROUTE_METHOD_DECORATORS: ReadonlySet<string> = new Set([
    'Get',
    'Post',
    'Put',
    'Patch',
    'Delete',
    'Head',
    'Options',
    'All',
]);

/** One route a NestJS controller declares. */
export interface DeclaredRoute {
    /** `Controller.handler`, for a failure message and a register key. */
    readonly where: string;
    /** The file that declares it. */
    readonly file: string;
    /** `file#Controller`, so declaration order is compared within one class. */
    readonly controller: string;
    /** The HTTP method decorator's name: `Get`, `Post`, …, `All`. */
    readonly method: string;
    /** The full path template, e.g. `/api/v1/foods/:id`. */
    readonly path: string;
    /** The handler's position among its class's methods. */
    readonly order: number;
    /** The name of every decorator on the handler, e.g. `['Get', 'WriteRateLimit']`. */
    readonly decorators: readonly string[];
    /** The name of each parameter decorator on the handler, e.g. `['Query', 'Req']`. */
    readonly parameters: readonly string[];
}

/**
 * The name a decorator is called by: `Get` for `@Get('x')` and for `@nest.Get('x')`. Pure.
 *
 * @param decorator - The decorator.
 * @returns The callee's last name, or `undefined` for anything but a reference or a call of one.
 */
function decoratorName(decorator: ts.Decorator): string | undefined {
    const callee = ts.isCallExpression(decorator.expression) ? decorator.expression.expression : decorator.expression;

    return referenceText(callee)?.split('.').at(-1);
}

/**
 * The string-literal paths a `@Controller(…)` or route decorator names: none → `['']`, a string, an array of strings,
 * or `{ path }`. Pure.
 *
 * @param decorator - The decorator.
 * @param where - The location, for the error.
 * @returns The paths.
 * @throws When a path is not a literal: a guard that cannot read a path cannot vouch for it.
 */
function routePaths(decorator: ts.Decorator, where: string): readonly string[] {
    const [argument] = ts.isCallExpression(decorator.expression) ? decorator.expression.arguments : [];

    if (argument === undefined) {
        return [''];
    }

    const path = ts.isObjectLiteralExpression(argument) ? objectProperties(argument).get('path') : argument;
    const elements = path !== undefined && ts.isArrayLiteralExpression(path) ? [...path.elements] : [path];

    return elements.map((element) => {
        const text = element !== undefined && ts.isExpression(element) ? literalText(element) : undefined;

        if (text === undefined) {
            throw new Error(`${where}: a route path that is not a string literal cannot be checked`);
        }

        return text;
    });
}

/**
 * Join a controller prefix and a route path into one path template. Pure.
 *
 * @param prefix - The `@Controller` path.
 * @param route - The handler's path.
 * @returns `/prefix/route`, with no doubled or trailing slash.
 */
function joinRoutePath(prefix: string, route: string): string {
    const segments = [...prefix.split('/'), ...route.split('/')].filter((segment) => segment.length > 0);

    return `/${segments.join('/')}`;
}

/**
 * Every route the given sources declare on a `@Controller` class, read from the syntax tree: one per controller prefix
 * × handler path × method decorator, in source order. Pure over the sources.
 *
 * @param sources - The files to read.
 * @returns The routes.
 * @throws When a controller or route path is not a string literal.
 */
export function declaredRoutes(sources: readonly SourceFile[]): readonly DeclaredRoute[] {
    const routes: DeclaredRoute[] = [];

    for (const source of sources) {
        visit(parse(source), (node) => {
            if (!ts.isClassDeclaration(node) || node.name === undefined) {
                return;
            }

            const controller = (ts.getDecorators(node) ?? []).find(
                (decorator) => decoratorName(decorator) === 'Controller',
            );

            if (controller === undefined) {
                return;
            }

            const className = node.name.text;
            const prefixes = routePaths(controller, `${source.file} ${className}`);

            node.members.filter(ts.isMethodDeclaration).forEach((member, order) => {
                const handler =
                    ts.isIdentifier(member.name) || ts.isStringLiteral(member.name) ? member.name.text : '(computed)';
                const where = `${className}.${handler}`;
                const handlerDecorators = ts.getDecorators(member) ?? [];
                const decorators = handlerDecorators.flatMap((decorator) => decoratorName(decorator) ?? []);
                const parameters = member.parameters.flatMap((parameter) =>
                    (ts.getDecorators(parameter) ?? []).map((decorator) => decoratorName(decorator) ?? '(unreadable)'),
                );

                for (const decorator of handlerDecorators) {
                    const method = decoratorName(decorator);

                    if (method === undefined || !ROUTE_METHOD_DECORATORS.has(method)) {
                        continue;
                    }

                    for (const prefix of prefixes) {
                        for (const route of routePaths(decorator, where)) {
                            routes.push({
                                where,
                                file: source.file,
                                controller: `${source.file}#${className}`,
                                method,
                                path: joinRoutePath(prefix, route),
                                order,
                                decorators,
                                parameters,
                            });
                        }
                    }
                }
            });
        });
    }

    return routes;
}

/**
 * Whether a route answers an HTTP method: its own decorator's, or every method for `@All`. Pure.
 *
 * @param route - The route.
 * @param method - A method decorator's name, e.g. `Get`.
 * @returns `true` when Nest routes that method to it.
 */
export function routeServes(route: Pick<DeclaredRoute, 'method'>, method: string): boolean {
    return route.method === method || route.method === 'All';
}

/**
 * Whether a route's path template answers a literal path, as Express matches it: `:param` is one segment, and a literal
 * segment matches regardless of case. A segment the matcher cannot read (a wildcard, an optional or a regex) is taken
 * to match, so it can only add a finding. Pure.
 *
 * @param template - The route's path template.
 * @param literal - The literal path.
 * @returns `true` when the route serves the path.
 */
export function routeTemplateMatches(template: string, literal: string): boolean {
    const wanted = template.split('/');
    const actual = literal.split('/');

    return (
        wanted.length === actual.length &&
        wanted.every(
            (segment, index) =>
                segment.startsWith(':') ||
                /[*?(]/u.test(segment) ||
                segment.toLowerCase() === actual[index]?.toLowerCase(),
        )
    );
}

/**
 * The routes that answer `method` at a literal path, in the order Express tries them within each controller. Pure.
 *
 * @param routes - The declared routes.
 * @param method - A method decorator's name, e.g. `Get`.
 * @param literal - The literal path.
 * @returns The serving routes, by controller and then declaration order; the first of one controller is the one that
 *   answers.
 */
export function servingRoutes(
    routes: readonly DeclaredRoute[],
    method: string,
    literal: string,
): readonly DeclaredRoute[] {
    return routes
        .filter((route) => routeServes(route, method) && routeTemplateMatches(route.path, literal))
        .sort((a, b) => a.controller.localeCompare(b.controller) || a.order - b.order);
}
