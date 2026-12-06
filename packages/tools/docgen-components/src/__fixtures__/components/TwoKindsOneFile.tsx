/**
 * @module fixtures/TwoKindsOneFile — two components in one file, each declaring its own kind.
 */

/**
 * The drawing half.
 *
 * @componentKind render
 */
export const DrawsRow = () => <span>row</span>;

/**
 * The deciding half.
 *
 * @componentKind orchestration
 */
export const DecidesRow = () => <DrawsRow />;
