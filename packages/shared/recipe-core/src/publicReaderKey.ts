/**
 * The names that wire the public-reader key between apps (specs/003A-signed-out-reading/contracts/publicReaderToken.md):
 * `packages/infra/global` writes the parameters and tags the secrets, and each service stack reads them. A subpath of
 * its own, so a CDK app imports these without the rest of the package.
 *
 * @module
 */
import { z } from 'zod';

import { PUBLIC_READER_TOKEN_ALG } from './publicReaderToken.js';

export { PUBLIC_READER_TOKEN_ALG };

/**
 * The private key as one generation's secret holds it. The provisioner writes it and recipe-service signs with it.
 */
export const publicReaderPrivateJwkSchema = z.strictObject({
    kty: z.literal('OKP'),
    crv: z.literal('Ed25519'),
    x: z.string().min(1),
    d: z.string().min(1),
    alg: z.literal(PUBLIC_READER_TOKEN_ALG),
    kid: z.string().min(1),
});

/** A parsed {@link publicReaderPrivateJwkSchema}. */
export type PublicReaderPrivateJwk = z.infer<typeof publicReaderPrivateJwkSchema>;

/** The SSM parameters `PublicReaderKeyStack` writes for one base stage. */
export type PublicReaderKeyParameter = 'jwks' | 'signing-key-secret-arn';

/** The tag every generation's secret carries, with the value that says it is this key. */
export const PUBLIC_READER_KEY_TAG = { key: 'kitchensink:key', value: 'public-reader-signing' } as const;

/** The tag whose value is the base stage, so a `sandbox` role reads no `prod` secret. */
export const PUBLIC_READER_STAGE_TAG = 'kitchensink:base-stage';

/**
 * One parameter's full name. Pure.
 *
 * @param baseStage - `prod` or `sandbox`.
 * @param parameter - Which value.
 * @returns The SSM parameter name.
 */
export function publicReaderKeyParameter(baseStage: string, parameter: PublicReaderKeyParameter): string {
    return `/kitchensink/${baseStage}/public-reader/${parameter}`;
}
