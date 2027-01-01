/**
 * Where a cooking session is, as a screen asks it. This module deliberately defines **no recipe-shaped type**: steps come
 * from the shipped `@kitchensink/recipe-core` (governance rule GR-007 AC-007-d).
 */
export type SessionStatus = 'cooking' | 'complete';
