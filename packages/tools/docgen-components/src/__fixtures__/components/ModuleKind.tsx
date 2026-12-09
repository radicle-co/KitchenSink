/**
 * @module fixtures/ModuleKind — a kind tag in the MODULE docblock, where it cannot say which component it is for.
 *
 * @componentKind render
 */
import type { FC } from 'react';

/** A component under a module docblock that carries the tag. */
export const ModuleKind: FC = () => <span>module</span>;
