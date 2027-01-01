import { describe, expect, it } from 'vitest';

import { APP_ENTRY, absentFromBundle, isBundleCandidatePath } from '../src/bundleCandidate.js';

const APP = APP_ENTRY;
const ORPHAN = 'packages/apps/commise/mobile/src/orphan.ts';
/** A file of the same package that ships, which shows the bundle lists that package by its repo path. */
const SIBLING = 'packages/apps/commise/mobile/src/shipped.ts';
const UI = 'packages/apps/commise/ui/src/thing.ts';

describe('isBundleCandidatePath', () => {
    it.each([
        'packages/apps/commise/mobile/src/a.ts',
        'packages/apps/commise/features/core/src/deep/a.native.tsx',
        'packages/shared/recipe-core/src/a.js',
        'packages/shared/a/src/types.d.ts.helpers/b.ts',
        'packages/shared/a/src/b.cjs',
        'packages/shared/a/src/b.mts',
    ])('takes %s', (file) => {
        expect(isBundleCandidatePath(file)).toBe(true);
    });

    it.each([
        'packages/apps/commise/mobile/App.tsx',
        'packages/apps/commise/mobile/metro.config.cjs',
        'packages/apps/commise/mobile/plugins/a.ts',
        'packages/apps/commise/mobile/src/a.d.ts',
        'packages/apps/commise/mobile/src/a.d.mts',
        'vendor/packages/shared/a/src/b.ts',
        'vendor/shared/a/src/b.ts',
        'packages/apps/other/web/src/a.ts',
        'packages/tools/commise/a/src/b.ts',
        // No package folder before `src/`.
        'packages/shared/src/a.ts',
        'packages/apps/commise/src/a.ts',
        'packages/shared/a//src/b.ts',
        'packages/shared/a/src/b.ts.snap',
        'packages/apps/commise/mobile/src/a.json',
        'packages/tools/esbuild/src/a.ts',
        'packages/services/identity/src/a.ts',
        'packages/clients/recipe/src/a.ts',
        'packages/infra/global/src/a.ts',
    ])('refuses %s, which the bundle cannot speak for', (file) => {
        expect(isBundleCandidatePath(file)).toBe(false);
    });
});

describe('isBundleCandidatePath on a hostile name', () => {
    // A branch can hold any file name. A pattern that can split `src/` two ways takes seconds on this one.
    it('answers in linear time', () => {
        const name = `packages/shared/a/${'src/'.repeat(40_000)}.`;
        const started = performance.now();

        expect(isBundleCandidatePath(name)).toBe(false);
        expect(performance.now() - started).toBeLessThan(500);
    });
});

describe('absentFromBundle', () => {
    it('is true for a file the bundle does not list', () => {
        expect(absentFromBundle([ORPHAN], [APP, SIBLING])).toBe(true);
    });

    it.each([
        ['one of the files is listed', [ORPHAN, APP], [APP, SIBLING]],
        [
            'the map lists no source of the file`s package by its repo path',
            [ORPHAN],
            [APP, `node_modules/x/${SIBLING}`],
        ],
        ['the map lists nothing', [ORPHAN], []],
        [
            'the map does not list the app entry, so its paths are not what we read them as',
            [ORPHAN],
            ['x/App.tsx', SIBLING],
        ],
        [
            'the file`s package ships built files, which may be stale',
            [UI],
            [APP, 'packages/apps/commise/ui/src/shipped.ts', 'packages/apps/commise/ui/dist/index.js'],
        ],
    ])('is false when %s', (_case, files, sources) => {
        expect(absentFromBundle(files, sources)).toBe(false);
    });
});
