/**
 * @module navigation/cookingStack — the root stack around a way into cooking mode from outside it (decisions/0233): at
 * most one cooking screen, and at most one editor for each recipe. Pure: it takes routes and gives routes, and every
 * route it keeps has its key, so its screen stays mounted.
 *
 * @pattern Policy — the stack rule, apart from the navigator that applies it
 */
interface StackRoute {
    readonly name: string;
    readonly params?: object;
}

interface CookingRoute {
    readonly name: 'CookingMode';
    readonly params: { readonly recipeId: string };
}

/**
 * @param routes - The root stack's routes, bottom first.
 * @param recipeId - The recipe to cook.
 * @returns The routes with every cooking screen taken out and a new one on top.
 */
export function routesForCooking<Route extends StackRoute>(
    routes: readonly Route[],
    recipeId: string,
): (Route | CookingRoute)[] {
    return [
        ...routes.filter(({ name }) => name !== 'CookingMode'),
        { name: 'CookingMode', params: { recipeId } } satisfies CookingRoute,
    ];
}

/**
 * @param routes - The root stack's routes, bottom first.
 * @param recipeId - The recipe to edit.
 * @returns The routes that end at that recipe's open editor, or `undefined` when it has none.
 */
export function routesToEditorOf<Route extends StackRoute>(
    routes: readonly Route[],
    recipeId: string,
): Route[] | undefined {
    const at = routes.findIndex(
        ({ name, params }) =>
            name === 'RecipeEdit' && params !== undefined && 'recipeId' in params && params.recipeId === recipeId,
    );

    return at === -1 ? undefined : routes.slice(0, at + 1);
}

/**
 * @param routes - The root stack's routes, bottom first.
 * @returns The routes that end at the top editor, of a new recipe or an open one, or `undefined` with no editor. A way
 *   out goes there first: an editor asks about its photos only from a screen that shows.
 */
export function routesToTopEditor<Route extends StackRoute>(routes: readonly Route[]): Route[] | undefined {
    const at = routes.findLastIndex(({ name }) => name === 'RecipeEdit' || name === 'RecipeCreate');

    return at === -1 ? undefined : routes.slice(0, at + 1);
}
