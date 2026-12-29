import type { KeyedHasher } from './wordShingles.js';

export function keyedShingleHash(_key: { readonly keyVersion: number; readonly key: string }): KeyedHasher {
    throw new Error('not built');
}
