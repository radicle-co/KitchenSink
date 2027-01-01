/**
 * @module @commise/features-recipes — the kept session for a test of a screen that shows cook marks or servings, as each
 * app root mounts it. The store is in memory and applies each command at once, through the record's own reducer, so a
 * test reads the result without waiting and no test leaks a mark into another.
 */
import { useState, type FC, type ReactNode } from 'react';

import { KeptSessionContext } from '../session/kept/KeptSessionContext.js';
import { applyKeptCommand } from '../session/kept/keptCommands.js';
import { EMPTY_KEPT_DOCUMENT, type KeptDocument } from '../session/kept/keptRecord.js';
import type { KeptSessionStore, KeptSnapshot } from '../session/kept/keptSessionStore.js';

/**
 * An in-memory kept store that is ready at once.
 *
 * @param doc - The record it starts with.
 * @returns The store.
 */
export function makeMemoryKeptStore(doc: KeptDocument = EMPTY_KEPT_DOCUMENT): KeptSessionStore {
    let snapshot: KeptSnapshot = { status: 'ready', doc };
    let held = doc;
    const listeners = new Set<() => void>();

    return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        dispatch: (command) => {
            const outcome = applyKeptCommand(held, command, new Date().toISOString());

            if (outcome.kind === 'applied') {
                held = outcome.doc;
                snapshot = { status: 'ready', doc: held };
                listeners.forEach((listener) => {
                    listener();
                });
            }

            return Promise.resolve(outcome);
        },
        scope: () => Promise.resolve(),
        clear: () => Promise.resolve(),
        reread: () => Promise.resolve(),
    };
}

/** A test's kept-session scope: one fresh store. */
export const CookMarksTestProvider: FC<{ readonly children: ReactNode }> = ({ children }) => {
    const [kept] = useState(() => makeMemoryKeptStore());

    return <KeptSessionContext.Provider value={kept}>{children}</KeptSessionContext.Provider>;
};

/**
 * What a detail body's shell binds, at rest: no marks, Screen on off, the description clamped. For a test that renders
 * the PURE body (`RecipeDetailBody`) directly. Spread it, then override what the test is about.
 */
export const idleDetailBodyState = {
    marks: {
        checkedLines: new Set<number>(),
        currentStep: undefined,
        toggleLine: (): void => undefined,
        toggleStep: (): void => undefined,
    },
    screenOn: { on: false, onChange: (): void => undefined },
    descriptionExpanded: false,
    onToggleDescription: (): void => undefined,
    nutritionExpanded: false,
    onToggleNutrition: (): void => undefined,
    // The pinned ingredients bar at rest: the card is in view, so no bar. (`ingredientsEndRef` is the web body's alone, and `onIngredientsLayout` and `onScroll` the native body's.)
    pinnedIngredients: { shown: false, open: false, onOpenChange: (): void => undefined },
    ingredientsEndRef: (): void => undefined,
    // And the NATIVE body's: where the ingredients block ends, and the page's scroll.
    onIngredientsLayout: (): void => undefined,
    onScroll: (): void => undefined,
} as const;
