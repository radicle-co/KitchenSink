/**
 * @module @commise/features-recipes/form — the contract the Source row's web and native leaves share (ADR-0089): the
 * three sheets it opens, and the one prop of the native leaf.
 * The row's data is the context's (`./sourceRowContext.ts`), not props.
 */
import type { StatementSurface } from '../actions/sourceStatement.js';

/** The three sheets the Source row opens: the first answer, a change of an answer not yet confirmed, and the downgrade of "I wrote this". */
export type SourceRowSheet = Extract<StatementSurface, 'firstAnswer' | 'change' | 'downgrade'>;

/** The native row's only prop: React Native has no declarative link, so opening the locked site is injected. */
export interface RecipeSourceFieldNativeProps {
    /** Open the locked site's address in the browser. Defaults to the platform's URL opener. */
    readonly onOpen?: (url: string) => void;
}
