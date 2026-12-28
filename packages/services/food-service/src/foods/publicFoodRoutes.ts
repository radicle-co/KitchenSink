/**
 * @module foods/publicFoodRoutes — see {@link PUBLIC_FOOD_ROUTES}.
 */
import { RequestMethod } from '@nestjs/common';
import type { RouteInfo } from '@nestjs/common/interfaces/index.js';

/**
 * The food routes anybody may call with no session: the data sources list, at both spellings (ADR-0011).
 *
 * ⛔ Each entry names its method. The auth middleware is bound to every path of `FoodsController`, so an entry without
 * one would also open `PATCH` and `DELETE` on `:id`, which `sources` matches. The module and the integration harness
 * both exclude exactly this list, so a test cannot describe a wider or narrower door than the service has. `HEAD` is
 * listed beside `GET` because Express answers it from the same handler: left out, a forged `HEAD` reaches the guard,
 * which counts it against the address until it refuses every caller there.
 */
export const PUBLIC_FOOD_ROUTES: readonly RouteInfo[] = [
    { path: 'api/v1/foods/sources', method: RequestMethod.GET },
    { path: 'api/v1/foods/sources', method: RequestMethod.HEAD },
    { path: 'v1/foods/sources', method: RequestMethod.GET },
    { path: 'v1/foods/sources', method: RequestMethod.HEAD },
];
