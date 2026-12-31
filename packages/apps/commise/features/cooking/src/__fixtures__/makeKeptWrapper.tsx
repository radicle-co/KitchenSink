import { KeptSessionContext } from '@commise/features-recipes/session';
import type { FC, ReactNode } from 'react';

import { makeKeptStore } from './makeKeptStore.js';

/**
 * The kept session around one test: one store for every mount of that test, so a recipe page hook and a cooking hook
 * share it as they do in an app. A test file makes a new one after each test.
 *
 * @returns The wrapper to pass to `render` or `renderHook`.
 * @sideEffect Scopes the new store to the test's cook.
 */
export function makeKeptWrapper(): FC<{ readonly children: ReactNode }> {
    const { kept } = makeKeptStore();
    void kept.scope('user_test');

    return ({ children }) => <KeptSessionContext value={kept}>{children}</KeptSessionContext>;
}
