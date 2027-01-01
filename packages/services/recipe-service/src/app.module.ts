import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';

import { AppConfigModule } from './config/config.module.js';
import { CommonModule } from './common/common.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { RecipesModule } from './recipes/recipes.module.js';
import { ImportModule } from './import/import.module.js';
import { RatingsModule } from './ratings/ratings.module.js';
import { IngredientsModule } from './ingredients/ingredients.module.js';
import { VersionsModule } from './versions/versions.module.js';
import { PhotosModule } from './photos/photos.module.js';
import { CollectionsModule } from './collections/collections.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { SearchModule } from './search/search.module.js';
import { AccountModule } from './account/account.module.js';
import { PublicReadModule } from './publicRead/publicRead.module.js';
import { AuthMiddleware } from './auth/auth.middleware.js';
import { ApiExceptionFilter } from './common/filters/apiException.filter.js';
import { throttlerModuleOptions } from './common/throttle/throttle.config.js';
import { UserThrottlerGuard } from './common/throttle/userThrottler.guard.js';
import { ErasureLockGuard } from './account/erasureLock.guard.js';

/**
 * Root application module. Wires the config, per-domain feature modules, the global Drizzle provider,
 * and the cross-cutting concerns: the API exception filter (`APP_FILTER`), rate limiting
 * (`ThrottlerModule` + the global {@link UserThrottlerGuard}, which keys per authenticated user — not per
 * ALB-shared IP), the HAZ-052 erasure write-lock ({@link ErasureLockGuard}, global — see its own
 * docstring for why a single `APP_GUARD` is the right seam over a per-service check), and the
 * fail-closed Clerk `AuthMiddleware` applied to every non-public route.
 */
@Module({
    imports: [
        AppConfigModule,
        ThrottlerModule.forRoot(throttlerModuleOptions),
        CommonModule,
        DatabaseModule,
        HealthModule,
        AuthModule,
        RecipesModule,
        ImportModule,
        RatingsModule,
        IngredientsModule,
        VersionsModule,
        PhotosModule,
        CollectionsModule,
        AnalyticsModule,
        SearchModule,
        AccountModule,
        PublicReadModule,
    ],
    providers: [
        {
            provide: APP_FILTER,
            useClass: ApiExceptionFilter,
        },
        {
            // Keys the rate limit on the authenticated app-user ULID (see UserThrottlerGuard) rather than
            // the ALB-shared `req.ip` the stock ThrottlerGuard uses.
            provide: APP_GUARD,
            useClass: UserThrottlerGuard,
        },
        {
            // HAZ-052 (Catastrophic) — rejects mutating requests from an owner with an in-flight erasure
            // job with 423, on every controller, unconditionally. See ErasureLockGuard's own docstring.
            provide: APP_GUARD,
            useClass: ErasureLockGuard,
        },
    ],
})
export class AppModule implements NestModule {
    public configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(AuthMiddleware)
            // The internal service-principal routes (CR-002 / U4a, U18) authenticate with a signed machine
            // token, NOT a Clerk user session token — the Clerk middleware would 401 them before their own
            // `ServiceErasureGuard` runs. Exclude them so that guard is their (fail-closed) enforcement
            // point. These are the ONLY routes not covered by the Clerk middleware besides the health probes.
            //
            // BOTH spellings must be listed, because `ServiceErasureController` answers on both: the
            // canonical `/api/{version}/` path AND the deprecated bare-`v1` alias it shipped on. Excluding
            // only one would fail-closed 401 the caller that used the other — and the callers here are the
            // identity deletion-worker / reconciliation Lambdas, which deploy independently of this service
            // and may still be dialing either path. See ADR-0011.
            //
            // ⛔ EVERY route that controller serves, not just the first one written. U18 added
            // `food-references` beside `erasure` under the same guard and this list was not widened, so the
            // worker's orphan arm — called BETWEEN food's tombstone and its completing erasure — 401'd on a
            // token the guard would have accepted. `app.module.test.ts` now pins the exclusions as an exact
            // SET, so a third route on this controller fails that test instead of failing in a stage.
            .exclude(
                { path: 'api/v1/internal/account/erasure', method: RequestMethod.POST },
                { path: 'v1/internal/account/erasure', method: RequestMethod.POST },
                { path: 'api/v1/internal/account/food-references', method: RequestMethod.POST },
                { path: 'v1/internal/account/food-references', method: RequestMethod.POST },
                // The public read takes no login: our web server asks it for a reader without an account.
                { path: 'api/v1/public/:locale/recipes/:id/retired', method: RequestMethod.GET },
                { path: 'api/v1/public/:locale/recipes/:id/address', method: RequestMethod.GET },
            )
            .forRoutes('*');
    }
}
