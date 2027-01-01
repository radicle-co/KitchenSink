import { KeptSessionContext, type KeptSessionStore } from '@commise/features-recipes/session';
import { createElement, type FC, type ReactNode } from 'react';

import { makeKeptStore } from './makeKeptStore.js';

/**
 * A signed-in kept store and the provider a cooking hook or screen reads it from.
 *
 * @param data - The storage to start from; pass an earlier store's map to stand in for a reload.
 * @param faults - As `makeKeptStore` takes them.
 * @returns The store, its storage and the provider.
 * @sideEffect Writes to the storage map as the store's commands land.
 */
export async function makeKeptSession(
    data?: Map<string, string>,
    faults?: Parameters<typeof makeKeptStore>[1],
): Promise<{
    readonly kept: KeptSessionStore;
    readonly data: Map<string, string>;
    readonly wrapper: FC<{ readonly children: ReactNode }>;
}> {
    const store = makeKeptStore(data, faults);
    await store.kept.scope('user_1');

    return {
        ...store,
        wrapper: ({ children }) => createElement(KeptSessionContext.Provider, { value: store.kept }, children),
    };
}
