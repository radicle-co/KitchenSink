import { KeptSessionContext, type KeptSessionStore } from '@commise/features-recipes/session';
import { createElement, type FC, type ReactNode } from 'react';

import { makeKeptStore } from './makeKeptStore.js';

/**
 * A signed-in kept store and the provider a cooking hook or screen reads it from.
 *
 * @param data - The storage to start from; pass an earlier store's map to stand in for a reload.
 * @returns The store, its storage and the provider.
 */
export async function makeKeptSession(data?: Map<string, string>): Promise<{
    readonly kept: KeptSessionStore;
    readonly data: Map<string, string>;
    readonly wrapper: FC<{ readonly children: ReactNode }>;
}> {
    const store = makeKeptStore(data);
    await store.kept.scope('user_1');

    return {
        ...store,
        wrapper: ({ children }) => createElement(KeptSessionContext.Provider, { value: store.kept }, children),
    };
}
