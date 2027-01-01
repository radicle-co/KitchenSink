/**
 * 003A T032: the signed-out public read reads no credential. A public answer is the same bytes for every caller, so
 * nothing under `recipe-service/src/publicRead` may name the `authorization` header, a caller token, a principal, a
 * header bag, a cookie or a session, or import from `src/auth/` or Clerk.
 *
 * An AST check, so a comment that names these things is not a finding. `ownerId`, which the recipe row carries, is not
 * a credential.
 *
 * ✅ THE FIX FOR A FAILURE: take what the public read needs from the URL and the database, never from the caller.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
    isTestFile,
    literalText,
    moduleNamedBy,
    parse,
    presentFiles,
    repoRoot,
    visit,
    type SourceFile,
} from './serviceSources.js';

const SCOPE = 'packages/services/recipe-service/src/publicRead';
const AUTH_FOLDER = 'packages/services/recipe-service/src/auth/';

/** Banned as any name in code. */
const NAMES = new Set([
    'extractBearer',
    'CallerToken',
    'CallerBearerToken',
    'CurrentPrincipal',
    'Principal',
    'Session',
    'Headers',
    'headers',
    'rawHeaders',
]);
/** Banned as a module, with anything under it: a token checked without the house middleware. */
const MODULES = ['@clerk', '@kitchensink/clerk-verify'];
/** Banned as any name or string, in any letter case: the header and the cookie bags. */
const ANY_CASE = new Set(['authorization', 'cookie', 'cookies', 'signedcookies', 'set-cookie']);
/** Banned where they name a member of something: these are the names a request carries its caller under. */
const MEMBERS = new Set(['principal', 'servicePrincipal', 'session']);

/** Whether an identifier names a member: `x.name`, `{ name: … }`, `{ name }` in a pattern or literal, a type member. */
function namesAMember(node: ts.Identifier, parent: ts.Node | undefined): boolean {
    if (parent === undefined) {
        return false;
    }

    if (ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) {
        return parent.name === node;
    }

    if (ts.isBindingElement(parent)) {
        return (parent.propertyName ?? parent.name) === node;
    }

    return ts.isShorthandPropertyAssignment(parent);
}

/** The module of the type form `import('x').T`, which {@link moduleNamedBy} does not see. */
function importTypeModule(node: ts.ImportTypeNode): string | undefined {
    return ts.isLiteralTypeNode(node.argument) ? literalText(node.argument.literal) : undefined;
}

/** Whether a module named in `file` reads or checks a credential. */
function isAuthModule(file: string, module: string): boolean {
    if (module.startsWith('.')) {
        return path.posix.join(path.posix.dirname(file), module).startsWith(AUTH_FOLDER);
    }

    return MODULES.some((banned) => module === banned || module.startsWith(`${banned}/`));
}

/** Every credential read in one file, as the text that was found. Pure. */
function credentialReads(source: SourceFile): readonly string[] {
    const found: string[] = [];
    const parents = new Map<ts.Node, ts.Node>();

    visit(parse(source), (node) => {
        ts.forEachChild(node, (child) => {
            parents.set(child, node);
        });

        const module = ts.isImportTypeNode(node) ? importTypeModule(node) : moduleNamedBy(node);

        if (module !== undefined && isAuthModule(source.file, module)) {
            found.push(module);
        }

        if (ts.isIdentifier(node)) {
            const banned =
                NAMES.has(node.text) ||
                ANY_CASE.has(node.text.toLowerCase()) ||
                (MEMBERS.has(node.text) && namesAMember(node, parents.get(node)));

            if (banned) {
                found.push(node.text);
            }
        }

        // `req['headers']` reads what `req.headers` reads.
        const key = ts.isElementAccessExpression(node) ? literalText(node.argumentExpression) : undefined;

        if (key !== undefined && NAMES.has(key)) {
            found.push(key);
        }

        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            if (ANY_CASE.has(node.text.toLowerCase()) || MEMBERS.has(node.text)) {
                found.push(node.text);
            }
        }
    });

    return found;
}

const inPublicRead = (contents: string): SourceFile => ({ file: `${SCOPE}/domain/fixture.ts`, contents });

describe('the detector: one planted breach per form', () => {
    it.each([
        ['the header as a property', 'const t = req.headers.authorization;'],
        ['the header as a string', "const t = req.get('Authorization');"],
        ['the header as a destructured name', 'const { authorization } = req.headers;'],
        ['extractBearer', 'const t = extractBearer(header);'],
        ['CallerToken', 'function f(token: CallerToken) {}'],
        ['CallerBearerToken', 'class C { f(@CallerBearerToken() token: unknown) {} }'],
        ['CurrentPrincipal', 'class C { f(@CurrentPrincipal() who: unknown) {} }'],
        ['the Principal type', 'function f(who: Principal) {}'],
        ['a cookie property', 'const c = req.cookies;'],
        ['a signed cookie property', 'const c = req.signedCookies;'],
        ['a cookie header string', "const c = req.get('Cookie');"],
        ['a session property', 'const s = req.session;'],
        ['principal as a property', 'const p = req.principal;'],
        ['principal as a string key', "const p = req['principal'];"],
        ['principal destructured', 'const { principal } = req;'],
        ['principal destructured under another name', 'const { principal: who } = req;'],
        ['an import from src/auth', "import { a } from '../../auth/bearer.js';"],
        ['a type import from src/auth', "import type { A } from '../../auth/principal.js';"],
        ['a re-export from src/auth', "export { a } from '../../auth/bearer.js';"],
        ['a dynamic import from src/auth', "const m = import('../../auth/bearer.js');"],
        ['a type query of src/auth', "let p: import('../../auth/principal.js').Who;"],
        ['the session decorator', 'class C { f(@Session() s: unknown) {} }'],
        ['the headers decorator', 'class C { f(@Headers() h: unknown) {} }'],
        ['the whole header bag', 'f(req.headers);'],
        ['the raw headers', 'f(req.rawHeaders);'],
        ['the header bag as a string key', "f(req['headers']);"],
        ['the raw headers as a string key', "f(req['rawHeaders']['x-api-key']);"],
        ['the service principal', 'const p = req.servicePrincipal;'],
        ['a Clerk token check', "import { verifyToken } from '@clerk/backend';"],
        ['the house Clerk check', "import { verifyClerkToken } from '@kitchensink/clerk-verify';"],
    ])('%s', (_name, contents) => {
        expect(credentialReads(inPublicRead(contents))).not.toEqual([]);
    });

    it.each([
        ['the owner id of the row', 'const a = recipe.ownerId;'],
        ['a comment', '// req.headers.authorization and the Principal are never read\nconst a = 1;'],
        ['an import from src/authors', "import { a } from '../../authors/dal/authorHandles.dal.js';"],
        ['a local variable named session', 'const session = 1;'],
        ['a response header the handler sets', "class C { @Header('Cache-Control', 'no-store') f() {} }"],
    ])('stays green on %s', (_name, contents) => {
        expect(credentialReads(inPublicRead(contents))).toEqual([]);
    });
});

describe('the tree', () => {
    const files = presentFiles([SCOPE]).filter((file) => file.endsWith('.ts') && !isTestFile(file));

    it('scans the public read, so an emptied or moved folder fails', () => {
        expect(files).not.toEqual([]);
    });

    it('reads no credential', () => {
        const findings = files.flatMap((file) =>
            credentialReads({ file, contents: readFileSync(path.join(repoRoot, file), 'utf8') }).map(
                (what) => `${file}: ${what}`,
            ),
        );

        expect(findings).toEqual([]);
    });
});

/** What would let a variable change an answer: `process.env`, or a module of the service's configuration. Pure. */
function environmentReads(source: SourceFile): readonly string[] {
    const found: string[] = [];

    visit(parse(source), (node) => {
        const module = ts.isImportTypeNode(node) ? importTypeModule(node) : moduleNamedBy(node);

        if (module === '@nestjs/config' || module?.split('/').includes('config') === true) {
            found.push(module);
        }

        if (
            ts.isPropertyAccessExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'process' &&
            node.name.text === 'env'
        ) {
            found.push('process.env');
        }
    });

    return found;
}

describe('no environment variable opens the public read', () => {
    it.each([
        ['a variable', "const on = process.env['OPEN'];"],
        ['the service configuration', "import { config } from '../../config/loadConfig.js';"],
        ['the configuration module', "import { ConfigService } from '@nestjs/config';"],
    ])('finds %s', (_name, contents) => {
        expect(environmentReads(inPublicRead(contents))).not.toEqual([]);
    });

    it('reads none in the tree', () => {
        const findings = presentFiles([SCOPE])
            .filter((file) => file.endsWith('.ts') && !isTestFile(file))
            .flatMap((file) =>
                environmentReads({ file, contents: readFileSync(path.join(repoRoot, file), 'utf8') }).map(
                    (what) => `${file}: ${what}`,
                ),
            );

        expect(findings).toEqual([]);
    });
});
