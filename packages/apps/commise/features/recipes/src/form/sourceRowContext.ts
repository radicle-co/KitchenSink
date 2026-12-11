/**
 * @module @commise/features-recipes/form — `SourceRowContext`: the editor surface hands the Source row its binding, and
 * `useSourceRow` reads it, so `RecipeSourceField` takes no data props and the row it switches on is its own data (owner law
 * 2026-12-06). One module for both platforms: two copies would be two context objects.
 *
 * @pattern Provider — the editor surface hands the Source row its binding, so the row reads its own state
 */
import { createContext, useContext } from 'react';

import type { SourceRowSheet } from './sourceFieldProps.js';
import type { SourceRowModel } from './sourceLink.js';

/** What the Source row reads from the editor session. */
export interface SourceRowBinding {
    /** What the row draws. */
    readonly row: SourceRowModel;
    /** The cook typed in the field. */
    readonly onChange: (text: string) => void;
    /** The cook left the field, or pressed its Done key: an unusable address is an error from now on. */
    readonly onTouched: () => void;
    /** "Remove source". */
    readonly onRemove: () => void;
    /** The cook asked to say, or change, where the recipe is from: open the statement sheet for this purpose. */
    readonly onAsk: (sheet: SourceRowSheet) => void;
    /** The support page for THIS recipe, or `undefined` when no address is configured: the help link is then not drawn. */
    readonly askHref: string | undefined;
    /** A counter the host advances when the sheet that changed this row closed: the answer takes focus. */
    readonly focusSignal: number;
}

/** The Source row's binding, provided by the editor surface. */
export const SourceRowContext = createContext<SourceRowBinding | undefined>(undefined);

/**
 * Read the Source row's binding from the nearest `SourceRowContext`.
 *
 * @returns The binding.
 * @throws {Error} when the row is rendered outside a `SourceRowContext`.
 */
export function useSourceRow(): SourceRowBinding {
    const binding = useContext(SourceRowContext);

    if (binding === undefined) {
        throw new Error(
            'RecipeSourceField must be rendered inside <SourceRowContext> (RecipeEditorSurface provides it).',
        );
    }

    return binding;
}
