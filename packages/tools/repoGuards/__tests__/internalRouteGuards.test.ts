/**
 * Every controller that serves an `internal` route carries a guard for a caller with no cook's session, on the class.
 * The user sign-in middleware does not cover these paths, so a class with no such guard answers anybody, and a guard
 * on one method leaves the next method open.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
    declaredRoutes,
    isTestFile,
    literalText,
    objectProperties,
    parse,
    presentFiles,
    referenceText,
    repoRoot,
    visit,
    type SourceFile,
} from './serviceSources.js';

const SCOPES = ['packages/services/recipe-service/src', 'packages/services/food-service/src'];
const ALLOWED_GUARDS = new Set(['ServiceErasureGuard', 'FoodServiceErasureGuard', 'PublicReaderGuard']);

/**
 * The names a class's own `@UseGuards(…)` decorators list.
 *
 * @param declaration - The class.
 * @returns The guard names.
 */
function classGuards(declaration: ts.ClassDeclaration): readonly string[] {
    return (ts.getDecorators(declaration) ?? []).flatMap((decorator) => {
        const call = decorator.expression;

        return ts.isCallExpression(call) && referenceText(call.expression) === 'UseGuards'
            ? call.arguments.map((argument) => referenceText(argument) ?? '')
            : [];
    });
}

/**
 * The paths a class's `@Controller(…)` names.
 *
 * @param declaration - The class.
 * @returns The literal paths; none for a class that is no controller.
 */
function controllerPrefixes(declaration: ts.ClassDeclaration): readonly string[] {
    return (ts.getDecorators(declaration) ?? []).flatMap((decorator) => {
        const call = decorator.expression;

        if (!ts.isCallExpression(call) || referenceText(call.expression) !== 'Controller') {
            return [];
        }

        return call.arguments
            .map((argument) =>
                ts.isObjectLiteralExpression(argument) ? objectProperties(argument).get('path') : argument,
            )
            .flatMap((path) => (path !== undefined && ts.isArrayLiteralExpression(path) ? [...path.elements] : [path]))
            .flatMap((path) => (path !== undefined && ts.isExpression(path) ? (literalText(path) ?? []) : []));
    });
}

/**
 * The controllers that serve a path with an `internal` segment, and whether each is guarded.
 *
 * @param sources - The files to read.
 * @returns One `file Class` entry per controller, mapped to whether its class carries an allowed guard.
 * @throws When a route path is not a string literal, as `declaredRoutes` does.
 */
function internalControllers(sources: readonly SourceFile[]): ReadonlyMap<string, boolean> {
    // Express matches a path in any case.
    const isInternal = (route: string): boolean => route.toLowerCase().split('/').includes('internal');
    const internal = new Set(
        declaredRoutes(sources)
            .filter((route) => isInternal(route.path))
            .map((route) => route.controller),
    );
    const found = new Map<string, boolean>();

    for (const source of sources) {
        visit(parse(source), (node) => {
            if (
                ts.isClassDeclaration(node) &&
                // By the prefix too: an inherited route is not one the class declares.
                (internal.has(`${source.file}#${node.name?.text ?? ''}`) || controllerPrefixes(node).some(isInternal))
            ) {
                found.set(
                    `${source.file} ${node.name?.text ?? ''}`,
                    classGuards(node).some((guard) => ALLOWED_GUARDS.has(guard)),
                );
            }
        });
    }

    return found;
}

/** A fixture controller with one route, under the given class decorators. */
const fixture = (decorators: string, methodDecorators = ''): SourceFile => ({
    file: 'fixture.controller.ts',
    contents: `${decorators} class Fixture { @Get('refs') ${methodDecorators} read(): void {} }`,
});

describe('the check reads a controller as Nest does', () => {
    it.each([
        ['no guard', fixture("@Controller('api/v1/internal/foods')")],
        ['a list of paths', fixture("@Controller(['api/v1/foods', 'v1/internal/foods'])")],
        ['another guard', fixture("@Controller('api/v1/internal/foods') @UseGuards(FoodAuthGuard)")],
        ['a path in capitals', fixture("@Controller('api/v1/Internal/foods')")],
        [
            'a class that declares no route itself',
            { file: 'fixture.controller.ts', contents: "@Controller('api/v1/internal/foods') class A extends Base {}" },
        ],
        [
            'a guard on the method only',
            fixture("@Controller('api/v1/internal/foods')", '@UseGuards(PublicReaderGuard)'),
        ],
    ])('finds %s', (_label, source) => {
        expect([...internalControllers([source]).values()]).toStrictEqual([false]);
    });

    it('passes a guarded internal controller and does not list a public one', () => {
        const guarded = fixture("@Controller('api/v1/internal/foods') @UseGuards(PublicReaderGuard)");

        expect([...internalControllers([guarded]).values()]).toStrictEqual([true]);
        expect([...internalControllers([fixture("@Controller('api/v1/foods')")])]).toStrictEqual([]);
    });

    it('refuses a path it cannot read', () => {
        expect(() => internalControllers([fixture('@Controller(PREFIX)')])).toThrow('not a string literal');
    });
});

describe('the services', () => {
    const found = internalControllers(
        presentFiles(SCOPES)
            .filter((file) => file.endsWith('.ts') && !isTestFile(file))
            .map((file) => ({ file, contents: readFileSync(path.join(repoRoot, file), 'utf8') })),
    );

    it('are read: the internal controllers that exist are found', () => {
        expect([...found.keys()]).toEqual(
            expect.arrayContaining([
                'packages/services/food-service/src/foods/publicRead.controller.ts PublicReadController',
                'packages/services/food-service/src/foods/serviceErasure.controller.ts ServiceErasureController',
                'packages/services/recipe-service/src/account/serviceErasure.controller.ts ServiceErasureController',
            ]),
        );
    });

    it('leave no internal controller without its guard', () => {
        expect([...found].filter(([, guarded]) => !guarded).map(([name]) => name)).toStrictEqual([]);
    });
});
