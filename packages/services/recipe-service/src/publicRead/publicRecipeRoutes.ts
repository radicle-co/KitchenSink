/**
 * @module publicRead/publicRecipeRoutes — see {@link PUBLIC_RECIPE_ROUTES}.
 */
import { RequestMethod } from '@nestjs/common';
import type { RouteInfo } from '@nestjs/common/interfaces/index.js';

/**
 * The recipe routes anybody may call with no session: the ones that the login check leaves out.
 *
 * ⛔ Each entry names its method, and `HEAD` is listed beside `GET` because Express answers it from the same handler.
 */
export const PUBLIC_RECIPE_ROUTES: readonly RouteInfo[] = [
    { path: 'api/v1/public/:locale/recipes/:id/retired', method: RequestMethod.GET },
    { path: 'api/v1/public/:locale/recipes/:id/retired', method: RequestMethod.HEAD },
    { path: 'api/v1/public/:locale/recipes/:id/address', method: RequestMethod.GET },
    { path: 'api/v1/public/:locale/recipes/:id/address', method: RequestMethod.HEAD },
];
