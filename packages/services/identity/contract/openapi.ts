/**
 * THE IDENTITY API's OpenAPI DOCUMENT — declared from the authored zod, for external consumption.
 *
 * This is the ONE place identity's routes, status codes and security requirements are described for integrators,
 * and it composes the SAME zod the service validates with and the clients import — so a shape cannot appear in the
 * document that the service does not actually serve.
 *
 * WHAT IT IS NOT: a code-generation input, and not the type authority (§15.2.1). Nothing in this repo compiles
 * against `openapi.yaml`; the authority is the zod exported from `@kitchensink/schema-identity`.
 *
 * WHY IT IS HAND-DECLARED RATHER THAN SCRAPED. `@nestjs/swagger` emits no response schema for a handler returning
 * an `interface` (§15.2.5) — and identity's handlers mostly have no declared return type at all (`async
 * getUserMe(ctx)` returns an inferred object literal), so a scraped document would be blind to every response body
 * on the service. Declaring them buys a document whose responses are real, `$ref`'d component schemas.
 *
 * ADDING AN ENDPOINT: add its schemas to a `*.schema.ts`, register the component here, and declare the path.
 * `components` is typed, so referencing a component that does not exist is a `typecheck` failure, and the generator
 * prints every response left without a body schema on each run.
 */
import { buildOpenApiDocument, withResponseOnOperations } from '@kitchensink/contract-gen';
import type { OpenApiBuildResult, OpenApiSpec } from '@kitchensink/contract-gen';
import { ACCOUNT_SUSPENDED_CODE } from '@kitchensink/clerk-verify';
import { z } from 'zod';

import { apiErrorSchema } from '../src/common/apiError.schema.js';
import {
    deleteUserMeResponseSchema,
    patchUserMeRequestSchema,
    userProfileAccountSchema,
    userProfileSchema,
    userProfileUserSchema,
} from '../src/users/users.schema.js';
import { avatarPresignQuerySchema, avatarPresignResponseSchema } from '../src/users/avatar.schema.js';
import {
    adminListUsersResponseSchema,
    adminReactivateUserResponseSchema,
    adminSuspendUserResponseSchema,
    adminUnsuspendUserResponseSchema,
    adminUserIdParamSchema,
    adminUserListItemSchema,
} from '../src/admin/admin.schema.js';
import { ageAssuranceSchema, recordAgeAssuranceRequestSchema } from '../src/ageAssurance/ageAssurance.schema.js';
import { healthStatusSchema } from '../src/health/health.schema.js';
import { patchUserSettingsRequestSchema, userSettingsSchema } from '../src/settings/settings.schema.js';

/** The named component schemas, keyed by the name the document publishes them under. */
const components = {
    ApiError: apiErrorSchema,
    UserProfileUser: userProfileUserSchema,
    UserProfileAccount: userProfileAccountSchema,
    UserProfile: userProfileSchema,
    PatchUserMeRequest: patchUserMeRequestSchema,
    DeleteUserMeResponse: deleteUserMeResponseSchema,
    UserSettings: userSettingsSchema,
    PatchUserSettingsRequest: patchUserSettingsRequestSchema,
    AgeAssurance: ageAssuranceSchema,
    RecordAgeAssuranceRequest: recordAgeAssuranceRequestSchema,
    AvatarPresignResponse: avatarPresignResponseSchema,
    AdminUserListItem: adminUserListItemSchema,
    AdminListUsersResponse: adminListUsersResponseSchema,
    AdminSuspendUserResponse: adminSuspendUserResponseSchema,
    AdminUnsuspendUserResponse: adminUnsuspendUserResponseSchema,
    AdminReactivateUserResponse: adminReactivateUserResponseSchema,
    HealthStatus: healthStatusSchema,
} as const;

/** `401` — the auth middleware found no valid Clerk session token. */
const unauthorized = { description: 'No valid Clerk session token.', schema: 'ApiError' } as const;

/** `403` — authenticated but lacking the `admin:users` scope. */
const forbidden = {
    description: 'Authenticated but lacking the `admin:users` scope (enforced by `ScopesGuard`).',
    schema: 'ApiError',
} as const;

/** `404` — no such user. */
const userNotFound = { description: 'No such user.', schema: 'ApiError' } as const;

/**
 * `400` — the `{userId}` path parameter is not a ULID.
 *
 * Ordered AFTER the guard: an unauthorized caller gets the `403` and never this, so the validation error cannot
 * be used as an existence oracle (`tests/adminParamValidation.test.ts` pins that precedence).
 */
const malformedUserId = {
    description: 'The `{userId}` path parameter is not a ULID.',
    schema: 'ApiError',
} as const;

/**
 * The `userId` path parameter every admin route takes.
 *
 * The schema is taken FROM the authored param contract rather than restated as `z.string()`, which is what it
 * used to be: the document claimed any string was addressable while the routes intended a ULID, and nothing
 * validated it either. One definition now backs the published document, the `400`, and the DTO.
 */
const userIdParameter = {
    name: 'userId',
    in: 'path',
    required: true,
    description: "The target user's app ULID (NOT the Clerk `sub`). A non-ULID value is a `400`.",
    schema: adminUserIdParamSchema.shape.userId,
} as const;

/** The five admin routes that act on one user and answer a single shape. */
const adminAction = (
    operationId: string,
    summary: string,
    description: string,
    schema: keyof typeof components & string,
) =>
    ({
        operationId,
        summary,
        description,
        parameters: [userIdParameter],
        responses: {
            '200': { description: 'Done.', schema },
            '400': malformedUserId,
            '401': unauthorized,
            '403': forbidden,
            '404': userNotFound,
        },
    }) as const;

/** The derived document plus its response-schema coverage report. */
const identityOpenApiSpec: OpenApiSpec<typeof components> = {
    title: 'Commise Identity API',
    version: '1.0.0',
    description:
        "The viewer's own profile and the admin user-management surface. Authentication is a Clerk SESSION " +
        'token verified IN THIS SERVICE by `AuthMiddleware` → `ClerkAuthService` (networkless, via the public ' +
        '`CLERK_JWT_KEY`, with `azp` enforced against an anchored pattern). There is deliberately NO ' +
        'trusted-header path: the service is fronted by a public ALB, so a client-suppliable ' +
        '`x-authorizer-context` would be forgeable (PR #39). On a first request the middleware ' +
        'read-through-CREATES the user, account and profile from the token claims, so a freshly signed-up ' +
        "viewer never sees a 404. Admin scopes come from the signed token's `public_metadata`. Every path is " +
        'also served under the DEPRECATED `/v1/*` alias held by consumers configured outside this repo — the ' +
        'Clerk dashboard webhook URL and already-shipped mobile builds (ADR-0011); only the canonical ' +
        '`/api/v1/*` form is documented. Error bodies are ALWAYS the shared `{ code, message, details? }` ' +
        'envelope: the `@Catch()`-all filter rewrites every failure into it (ARCH-PS-2).',
    servers: [
        { url: 'https://identity.commise.app', description: 'production' },
        {
            url: 'https://identity.sandbox.commise.app',
            description: 'sandbox — the SINGLE shared identity service every PR preview signs in against (ADR-0001)',
        },
    ],
    securitySchemes: {
        clerkSession: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
            description:
                'A Clerk session token, verified in-process. Admin routes additionally require the ' +
                "`admin:users` scope from the token's `public_metadata`.",
        },
    },
    defaultSecurity: ['clerkSession'],
    components,
    paths: {
        '/api/v1/users/me': {
            get: {
                operationId: 'getUserMe',
                summary: "Read the signed-in viewer's profile",
                description:
                    'Read-through: on a first request the auth middleware has already created the user, account ' +
                    'and profile rows from the verified token claims, so this does not 404 for a new signup.',
                responses: {
                    '200': { description: "The viewer's profile.", schema: 'UserProfile' },
                    '401': unauthorized,
                    '404': userNotFound,
                },
            },
            patch: {
                operationId: 'patchUserMe',
                summary: "Update the signed-in viewer's profile",
                description:
                    'Partial update of `displayName` and/or `avatarKey`. An UNKNOWN FIELD IS A `400` — the body ' +
                    'schema is strict. A `displayName` change also publishes a handle-sync event so the recipe ' +
                    'service corrects its denormalized author handles; a failed publish does not fail the rename ' +
                    '(reconciliation backstops it). An empty object `{}` is an accepted no-op, but a request ' +
                    'with NO BODY AT ALL is a `400` — a write that carries nothing is malformed, not a success.',
                requestBody: { description: 'The fields to change.', schema: 'PatchUserMeRequest' },
                responses: {
                    '200': { description: 'The updated profile.', schema: 'UserProfile' },
                    '400': {
                        description:
                            'Validation failure — over-long `displayName`, malformed `avatarKey`, an unknown ' +
                            'field, or an absent body. `details.fields` carries the individual messages, each ' +
                            'prefixed with the field it names; `message` is those same messages joined.',
                        schema: 'ApiError',
                    },
                    '401': unauthorized,
                    '404': userNotFound,
                },
            },
            delete: {
                operationId: 'deleteUserMe',
                summary: 'Close the signed-in viewer’s account',
                description:
                    '`202`, not `204`: closure is asynchronous. It tombstones the user, scrubs the avatar, writes ' +
                    'an append-only audit row in the SAME transaction as the state change, and hands the durable, ' +
                    'reversible Clerk ban to the deletion-worker (the only holder of the Clerk secret). ' +
                    'RECOVERABLE by an admin via the reactivate route — this is closure, not GDPR erasure.',
                responses: {
                    '202': { description: 'Closure initiated.', schema: 'DeleteUserMeResponse' },
                    '401': unauthorized,
                    '403': {
                        description:
                            'The caller is a Clerk TEST PRINCIPAL and this deployment enforces test-principal ' +
                            'containment (`TEST_PRINCIPAL_CONTAINED`, ADR-0040). Nothing was changed: closing a ' +
                            'test-pool account would ban a shared pool member. Never returned for a real user.',
                        schema: 'ApiError',
                    },
                    '404': userNotFound,
                },
            },
        },
        '/api/v1/users/me/settings': {
            get: {
                operationId: 'getUserSettings',
                summary: "Read the signed-in viewer's settings",
                description:
                    'Always fully resolved: a setting the viewer never chose is answered as its default (the ' +
                    'published `SETTINGS_DEFAULTS`), and the read writes nothing. Served only under `/api/v1/` — ' +
                    'there is no deprecated bare alias for this path (ADR-0059).',
                responses: {
                    '200': { description: "The viewer's settings.", schema: 'UserSettings' },
                    '401': unauthorized,
                },
            },
            patch: {
                operationId: 'patchUserSettings',
                summary: "Change the signed-in viewer's settings",
                description:
                    'Changes only the settings named in the body; last write wins, per setting. An UNKNOWN FIELD ' +
                    'IS A `400` — the body schema is strict — and `{}` is an accepted no-op that writes nothing. ' +
                    'A request with NO BODY AT ALL is a `400`.',
                requestBody: { description: 'The settings to change.', schema: 'PatchUserSettingsRequest' },
                responses: {
                    '200': { description: 'The resolved settings after the change.', schema: 'UserSettings' },
                    '400': {
                        description: 'A non-boolean value, an unknown field, or an absent body.',
                        schema: 'ApiError',
                    },
                    '401': unauthorized,
                    '403': {
                        description:
                            'The account is closed (`Account is closed`). Nothing was written, so personal data ' +
                            'is never recreated after an erasure.',
                        schema: 'ApiError',
                    },
                },
            },
            delete: {
                operationId: 'resetUserSettings',
                summary: "Restore the signed-in viewer's settings to never chosen",
                description:
                    'Deletes the caller\'s settings row, so every setting is "never chosen" again and `GET` answers the ' +
                    "defaults. Idempotent: a viewer with no row also gets `204`. It touches only the caller's own row. " +
                    'This is the only way back to "never chosen" — `PATCH` cannot clear a setting.',
                responses: {
                    '204': { description: 'Every setting is back to never chosen.' },
                    '401': unauthorized,
                },
            },
        },
        '/api/v1/users/me/age-assurance': {
            get: {
                operationId: 'getAgeAssurance',
                summary: 'Read the age floor on record for the signed-in viewer',
                description:
                    'The floor on record, or `null` with none; the reader decides what a floor allows. The account’s ' +
                    'status is read from the database. Served only under `/api/v1/` (ADR-0116).',
                responses: {
                    '200': { description: 'The floor on record.', schema: 'AgeAssurance' },
                    '401': unauthorized,
                    '403': {
                        description:
                            'The account is closed (`Account is closed`) or suspended, as the database has it.',
                        schema: 'ApiError',
                    },
                },
            },
            post: {
                operationId: 'recordAgeAssurance',
                summary: 'Record that the viewer confirmed the age limit',
                description:
                    'Keeps one record for each account; the first record stays, and a second call also answers `204`. ' +
                    'No birth date and no age is sent. An UNKNOWN FIELD IS A `400` (ADR-0116).',
                requestBody: { description: 'What the viewer confirmed.', schema: 'RecordAgeAssuranceRequest' },
                responses: {
                    '204': { description: 'The confirmation is on record.' },
                    '400': { description: 'A value or a field this route does not take.', schema: 'ApiError' },
                    '401': unauthorized,
                    '403': {
                        description:
                            'The account is closed (`Account is closed`) or suspended, as the database has it. ' +
                            'Nothing was written.',
                        schema: 'ApiError',
                    },
                },
            },
        },
        '/api/v1/users/me/avatar/presign': {
            post: {
                operationId: 'presignAvatarUpload',
                summary: 'Get a presigned S3 PUT URL for an avatar',
                description:
                    'Image bytes NEVER traverse this service. `type` and `size` are baked into the signature as ' +
                    '`ContentType`/`ContentLength`, so S3 itself rejects an upload that does not match what was ' +
                    'presigned. The URL expires in 5 minutes. The admitted MIME types and the size cap are ' +
                    'enforced by the service and reported in the `400`, deliberately NOT restated in this ' +
                    'document — a copy of a security rule that can disagree with the enforcer is worse than none.',
                parameters: [
                    {
                        name: 'type',
                        in: 'query',
                        required: true,
                        description: "The image's MIME type. Must be one of the admitted image types.",
                        schema: avatarPresignQuerySchema.shape.type,
                    },
                    {
                        name: 'size',
                        in: 'query',
                        required: true,
                        description:
                            "The image's exact byte length, sent as a decimal string and coerced. A value " +
                            'that is not a positive integer is a `400`; the CAP is enforced by the service and ' +
                            'reported in its own `400`.',
                        schema: avatarPresignQuerySchema.shape.size,
                    },
                ],
                responses: {
                    '200': {
                        description: 'The presigned PUT URL and the resulting public URL.',
                        schema: 'AvatarPresignResponse',
                    },
                    '400': {
                        description: 'Unadmitted `type`, or a `size` outside the permitted range.',
                        schema: 'ApiError',
                    },
                    '401': unauthorized,
                },
            },
        },
        '/api/v1/admin/users': {
            get: {
                operationId: 'adminListUsers',
                summary: 'Search users (admin)',
                description:
                    'Substring match on email/name, exact match on `sub`. Echoes the EFFECTIVE `limit`/`offset` ' +
                    'including the server-applied defaults, so a caller paginating need not reimplement them.',
                parameters: [
                    { name: 'email', in: 'query', description: 'Substring match on email.', schema: z.string() },
                    {
                        name: 'name',
                        in: 'query',
                        description: 'Substring match on the synced name.',
                        schema: z.string(),
                    },
                    { name: 'sub', in: 'query', description: 'Exact match on the app-user ULID.', schema: z.string() },
                    { name: 'limit', in: 'query', description: 'Page size, decimal string.', schema: z.string() },
                    { name: 'offset', in: 'query', description: 'Page offset, decimal string.', schema: z.string() },
                ],
                responses: {
                    '200': { description: 'The matching users.', schema: 'AdminListUsersResponse' },
                    '401': unauthorized,
                    '403': forbidden,
                },
            },
        },
        '/api/v1/admin/users/{userId}/suspend': {
            post: adminAction(
                'adminSuspendUser',
                'Suspend a user (admin)',
                'Blocks the account. Recoverable via the unsuspend route.',
                'AdminSuspendUserResponse',
            ),
        },
        '/api/v1/admin/users/{userId}/unsuspend': {
            post: adminAction(
                'adminUnsuspendUser',
                'Lift a suspension (admin)',
                'Returns a suspended account to `active`.',
                'AdminUnsuspendUserResponse',
            ),
        },
        '/api/v1/admin/users/{userId}/reactivate': {
            post: adminAction(
                'adminReactivateUser',
                'Recover a CLOSED account (admin)',
                'Admin-mediated recovery of a tombstoned account (CR-002 U2). Self-service recovery is not ' +
                    'buildable — `@clerk/backend` has no server-side sign-in-attempt verification and a banned ' +
                    'user cannot sign in to be verified — so a support agent verifies the owner out-of-band and ' +
                    'calls this. Clears the tombstone and writes the audit row in ONE transaction.',
                'AdminReactivateUserResponse',
            ),
        },
        '/health': {
            get: {
                operationId: 'getHealth',
                summary: 'Liveness probe',
                description:
                    'Static. Deliberately does NOT touch the database — a transient RDS blip must not make ECS ' +
                    'kill an otherwise-healthy container. Deliberately PUBLIC — the ALB target group calls it ' +
                    'with no credential, and a consumer checking for contract skew must be able to ask before it ' +
                    'holds one. `contractHash` is that skew signal (§15.2.5): a client whose pinned ' +
                    '`@kitchensink/schema-identity` fingerprint differs WARNS and keeps working.',
                security: [],
                responses: { '200': { description: 'The process is up.', schema: 'HealthStatus' } },
            },
        },
        '/health/ready': {
            get: {
                operationId: 'getReadiness',
                summary: 'Readiness probe',
                description:
                    'Probes the database so the ALB can drain an instance whose database is unreachable ' +
                    '(ARCH-PS-3). The cause is deliberately swallowed: it can embed connection strings.',
                security: [],
                responses: {
                    '200': { description: 'Ready to serve traffic.', schema: 'HealthStatus' },
                    '503': { description: 'Database not reachable (`NOT_READY`).', schema: 'ApiError' },
                },
            },
        },
    },
};

/**
 * The identity OpenAPI document and its coverage report.
 *
 * The suspended-account `403` is added here to every operation a Clerk session reaches, rather than written on each
 * route: the auth middleware answers it before any handler runs (ADR-0081). Erasure is exempt in the verifier and not
 * in this document. A route's own `403` keeps its meaning and gains this one.
 */
export const identityOpenApiDocument: OpenApiBuildResult = buildOpenApiDocument({
    ...identityOpenApiSpec,
    paths: withResponseOnOperations<keyof typeof components & string>(identityOpenApiSpec.paths, {
        status: '403',
        response: {
            description: `The token is genuine but its account is suspended: \`code: ${ACCOUNT_SUSPENDED_CODE}\` (ADR-0081). Answered before the route runs; the erasure route alone is exempt.`,
            schema: 'ApiError',
        },
        appliesTo: (operation) => operation.security === undefined || operation.security.includes('clerkSession'),
    }),
});
