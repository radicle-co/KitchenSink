/**
 * T135 — the `/api/v1/account` REST surface (GDPR account erasure).
 *
 * Thin controller: the `@OwnerId()` decorator reads the authenticated owner key from `req.principal`
 * (set by the fail-closed `AuthMiddleware`) and every decision is delegated to {@link ErasureService}.
 * The service's `GoneException`/`BadRequestException`/`ServiceUnavailableException` are translated to
 * HTTP by the global `ApiExceptionFilter`, which passes framework exceptions through untouched — so the
 * `410` body is exactly the contract's `{ code: 'ACCOUNT_ALREADY_ERASED', message: … }`.
 *
 * VALIDATION IS `nestjs-zod`'s CONTROLLER-SCOPED PIPE over a DTO that IS the published contract, replacing a
 * `class-validator` `ValidationPipe`. Two behaviours the swap preserves exactly, because on this route they
 * are safety properties rather than conveniences:
 *
 *  - **A body that omits or empties `confirmationPhrase` is still a `400`**, from the pipe; and a request with
 *    NO BODY at all — which bypasses the pipe entirely — is still a `400` from {@link ErasureService}. Belt
 *    AND braces, unchanged.
 *  - **An `ownerId` a client tries to smuggle in is REFUSED.** Three behaviours in sequence: the old pipe's
 *    `whitelist: true` stripped it, zod's default `z.object` also stripped it, and `z.strictObject` (GR-017
 *    §17-c) now answers `400`. It could never have redirected the erasure under any of them (the owner comes
 *    from the verified token and the body's is simply not read) — but erasure is IRREVERSIBLE, so a caller who
 *    misunderstood the field must be told, not given a `202`.
 *
 * The `export` route has no body or query, so the pipe is inert on it: `nestjs-zod`'s pipe returns the value
 * untouched for any parameter whose metatype is not a `createZodDto` class.
 */
import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, UsePipes } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';

import { CurrentPrincipal, OwnerId } from '../auth/currentPrincipal.decorator.js';
import { actingPrincipalOf, type Principal } from '../auth/principal.js';
import { ErasureService } from './erasure.service.js';
import { AccountExportService } from './export.service.js';
import { ErasureRequestDto, type ErasureRequestAcceptedResponse } from './dto/erasure.dto.js';
import type { AccountExport } from './account.schema.js';
import { ExportRateLimit, WriteRateLimit } from '../common/throttle/throttle.decorators.js';
import { SkipErasureLock } from './skipErasureLock.decorator.js';

// Canonically served under the `/api/{version}/` prefix. The bare `v1/...` entry is a DEPRECATED ALIAS:
// `/v1/*` is live in production and held by consumers configured OUTSIDE this repo (the Clerk dashboard
// webhook URL) as well as already-shipped mobile builds and cached web bundles, whose endpoints were
// inlined at build time. Removing it REQUIRES updating the Clerk dashboard first — see ADR-0011.
@Controller(['api/v1/account', 'v1/account'])
@UsePipes(ZodValidationPipe)
export class AccountController {
    public constructor(
        private readonly erasure: ErasureService,
        private readonly exporter: AccountExportService,
    ) {}

    /**
     * `GET /api/v1/account/export` — the CALLER'S OWN recipe-domain personal data as one structured,
     * machine-readable JSON document (GDPR Art. 15 access + Art. 20 portability). The read-only mirror of
     * the erasure endpoint: it returns the same owner-scoped roots erasure removes/keeps.
     *
     * The owner is taken from the VERIFIED token (`@OwnerId()`) and never from the request — there is no
     * body or query parameter that can redirect the export at another account, exactly as with erasure.
     *
     * Rate-limited with the dedicated (tightest) export cap rather than the generous read default: the
     * export assembles six owner-scoped tables into one payload, so it is the heaviest single read and a
     * data-egress surface, while a genuine "download my data" request is infrequent.
     *
     * NOT `@SkipErasureLock()`-relevant: `ErasureLockGuard` only locks MUTATING requests, and this is a
     * read — an in-flight erasure does not block the caller from exporting what is still held.
     */
    @Get('export')
    @ExportRateLimit()
    // The answer holds private addresses, so nothing may keep it.
    @Header('Cache-Control', 'private, no-store')
    public async exportAccount(@OwnerId() ownerId: string): Promise<AccountExport> {
        return this.exporter.exportForOwner(ownerId);
    }

    /**
     * `POST /api/v1/account/erasure` — request GDPR erasure of the CALLER'S OWN account data.
     *
     * Returns `202` (not the POST default `201`) per the contract: the work is asynchronous and no
     * resource is created at this URL. The owner is taken from the verified token and never from the
     * body — an `ownerId` a client tried to smuggle in is REFUSED with a `400` by the strict schema, and would
     * be ignored regardless, because it is simply not read.
     *
     * The body is optional; Express yields `{}` when none is sent, which the DTO accepts.
     *
     * Rate-limited as a write (not a bespoke tighter limit): erasure is an authenticated, self-only,
     * idempotent async-enqueue (repeat calls return `410 ALREADY_ERASED` or re-accept the same job, replacing its choice
     * until the job's row step ran), so the generous write cap is sufficient and a dedicated group would be unjustified indirection.
     *
     * `@SkipErasureLock()` (HAZ-052): this route is a POST — normally exactly what `ErasureLockGuard`
     * locks — but it is the route that REPORTS "erasure already in flight" via its own idempotent C-007
     * outcome map (202 with the existing job, never a second enqueue). Locking it would shadow that
     * behaviour with a 423 the moment the job it is meant to report on exists.
     */
    @Post('erasure')
    @HttpCode(HttpStatus.ACCEPTED)
    @WriteRateLimit()
    @SkipErasureLock()
    public async requestErasure(
        @CurrentPrincipal() principal: Principal,
        @Body() body?: ErasureRequestDto,
    ): Promise<ErasureRequestAcceptedResponse> {
        return this.erasure.requestErasure(actingPrincipalOf(principal), body);
    }
}
