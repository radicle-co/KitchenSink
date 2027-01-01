import { decodeOrigin, readSourceOf, type OriginSource } from '@kitchensink/recipe-core/recipe-state';

/**
 * A selected row with the source the domain reads decoded from its `origin` (ADR-0104): the one place a DAL read turns the stored
 * origin into the triple. An absent row stays absent, so a caller returns the result of `[row] = await select(...)` as it is
 * (the guard is here because `noUncheckedIndexedAccess` is off, DD19).
 *
 * @param row - The row that selected `origin`, or `undefined` when the query matched nothing.
 * @returns The row without `origin` and with the decoded source, or `undefined`. Pure.
 * @throws {UnmappedOriginError} For an origin this release does not know.
 */
export function withDecodedSource<T extends { readonly origin: string }>(
    row: T | undefined,
): (Omit<T, 'origin'> & OriginSource) | undefined {
    if (row === undefined) {
        return undefined;
    }

    const { origin, ...rest } = row;

    return { ...rest, ...readSourceOf(decodeOrigin(origin)) };
}
