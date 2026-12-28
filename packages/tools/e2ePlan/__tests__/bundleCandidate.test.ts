import { describe, expect, it } from 'vitest';

import { isBundleCandidatePath } from '../src/bundleCandidate.js';

describe('isBundleCandidatePath', () => {
    it.each([
        'packages/apps/commise/mobile/src/a.ts',
        'packages/apps/commise/features/core/src/deep/a.native.tsx',
        'packages/shared/recipe-core/src/a.js',
        'packages/clients/recipe/src/a.ts',
        'packages/shared/a/src/types.d.ts.helpers/b.ts',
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
        'packages/shared/a/src/b.ts.snap',
        'packages/apps/commise/mobile/src/a.json',
        'packages/tools/esbuild/src/a.ts',
        'packages/services/identity/src/a.ts',
        'packages/infra/global/src/a.ts',
    ])('refuses %s, which the bundle cannot speak for', (file) => {
        expect(isBundleCandidatePath(file)).toBe(false);
    });
});
