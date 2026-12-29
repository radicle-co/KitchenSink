/**
 * T135-test — unit tests for {@link AccountController}: the pure request→service→response mapping over a
 * mocked {@link ErasureService}.
 *
 * Requirement → test map:
 *
 *   - **FR-038 / REQ-IF-007 (owner scoping)** — the owner is ALWAYS the `@OwnerId()`-injected app-user
 *     ULID from the verified token; a client-supplied `ownerId` in the body can never redirect the
 *     erasure at another account (that would be account-takeover-grade IDOR).
 *     → `describe('the owner key')`
 *   - **api.openapi.yaml `requestAccountErasure`** — the body carries a REQUIRED `confirmationPhrase`
 *     (enforced by the DTO pipe + service, integration-tested), and the response is returned verbatim as
 *     `{ jobId, status }` with no invented fields.
 *     → `describe('the request body')` / `describe('the response')`
 *
 * The `401`-on-missing-principal path lives in `@OwnerId()` itself
 * (`auth/__tests__/currentPrincipal.decorator.test.ts`); the wire status codes (`202`/`410`) are pinned
 * over real HTTP by the integration tier (T137).
 */
import { HEADERS_METADATA } from '@nestjs/common/constants.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { AccountController } from '../account.controller.js';
import type { ErasureService } from '../erasure.service.js';
import type { AccountExportService } from '../export.service.js';
import type { AccountExport } from '../account.schema.js';
import type { Principal } from '../../auth/principal.js';
import { ACCOUNT_ERASURE_CONFIRMATION_PHRASE, type ErasureRequestDto } from '../dto/erasure.dto.js';

type ServiceMock = { [K in keyof ErasureService]: ReturnType<typeof vi.fn> };
type ExportMock = { [K in keyof AccountExportService]: ReturnType<typeof vi.fn> };

const OWNER = 'owner-1';
/** The verified principal the decorator resolves. Its acting slice is what the erasure service decides on. */
const PRINCIPAL: Principal = {
    userId: OWNER,
    sub: 'user_clerk',
    scopes: [],
    permissions: [],
    roles: [],
    principalKind: 'real',
    containment: 'enforce',
};
const ACTING = { userId: OWNER, principalKind: 'real', containment: 'enforce' } as const;
const ACCEPTED = { jobId: '00000000-0000-4000-8000-0000000000e1', status: 'queued' } as const;
const EXPORT_DOC: AccountExport = {
    exportedAt: '2026-07-24T00:00:00.000Z',
    ownerId: OWNER,
    recipes: [],
    collections: [],
    ratings: [],
    photos: [],
    versions: [],
    authorHandles: [],
};

let erasure: ServiceMock;
let exporter: ExportMock;
let controller: AccountController;

beforeEach(() => {
    erasure = { requestErasure: vi.fn().mockResolvedValue(ACCEPTED), requestServiceErasure: vi.fn() };
    exporter = { exportForOwner: vi.fn().mockResolvedValue(EXPORT_DOC) };
    controller = new AccountController(
        erasure as unknown as ErasureService,
        exporter as unknown as AccountExportService,
    );
});

describe('the owner key', () => {
    it('passes the authenticated owner id through to the service', async () => {
        await controller.requestErasure(PRINCIPAL, {} as ErasureRequestDto);

        expect(erasure.requestErasure).toHaveBeenCalledExactlyOnceWith(ACTING, {});
    });

    it('IGNORES an ownerId smuggled in the body — erasure is only ever scoped to the caller', async () => {
        const hostile = { ownerId: 'victim-2', confirmationPhrase: ACCOUNT_ERASURE_CONFIRMATION_PHRASE };

        await controller.requestErasure(PRINCIPAL, hostile as ErasureRequestDto);

        const [ownerArg] = erasure.requestErasure.mock.calls[0] ?? [];
        expect(ownerArg).toEqual(ACTING);
        expect(ownerArg).not.toMatchObject({ userId: 'victim-2' });
    });
});

describe('the request body', () => {
    it('forwards an absent body straight through — the REQUIRED-phrase gate lives in the DTO pipe + service, not here', async () => {
        // The controller is a thin pass-through; it does not itself enforce the phrase. The DTO's
        // ValidationPipe rejects a present-but-empty body and ErasureService rejects an absent one — both
        // proven over the wire in the T137 integration tier. Here we only pin that the controller forwards
        // whatever it is given (undefined included) to the service unchanged.
        await controller.requestErasure(PRINCIPAL, undefined);

        expect(erasure.requestErasure).toHaveBeenCalledExactlyOnceWith(ACTING, undefined);
    });

    it('forwards a supplied confirmation phrase to the service for validation', async () => {
        const body: ErasureRequestDto = { confirmationPhrase: ACCOUNT_ERASURE_CONFIRMATION_PHRASE };

        await controller.requestErasure(PRINCIPAL, body);

        expect(erasure.requestErasure).toHaveBeenCalledExactlyOnceWith(ACTING, body);
    });
});

describe('GET /api/v1/account/export', () => {
    it('scopes the export to the authenticated owner id — never a client-supplied value', async () => {
        await controller.exportAccount(OWNER);

        expect(exporter.exportForOwner).toHaveBeenCalledExactlyOnceWith(OWNER);
    });

    it('returns the assembled export document verbatim', async () => {
        const result = await controller.exportAccount(OWNER);

        expect(result).toBe(EXPORT_DOC);
    });

    it('propagates a service rejection untouched for the exception filter to map', async () => {
        const failure = new Error('boom');
        exporter.exportForOwner.mockRejectedValue(failure);

        await expect(controller.exportAccount(OWNER)).rejects.toBe(failure);
    });
});

describe('the response', () => {
    it('returns the service result verbatim — exactly { jobId, status }, no invented fields', async () => {
        const result = await controller.requestErasure(PRINCIPAL, {} as ErasureRequestDto);

        expect(result).toEqual(ACCEPTED);
        expect(Object.keys(result).sort()).toEqual(['jobId', 'status']);
    });

    it('propagates a service rejection untouched for the exception filter to map', async () => {
        const failure = new Error('boom');
        erasure.requestErasure.mockRejectedValue(failure);

        await expect(controller.requestErasure(PRINCIPAL, {} as ErasureRequestDto)).rejects.toBe(failure);
    });
});

describe('the export answer', () => {
    it('is kept by no cache: it holds private addresses', () => {
        const handler = Object.getOwnPropertyDescriptor(AccountController.prototype, 'exportAccount')?.value as object;

        expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toStrictEqual([
            { name: 'Cache-Control', value: 'private, no-store' },
        ]);
    });
});
