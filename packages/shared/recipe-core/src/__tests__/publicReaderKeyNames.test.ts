/**
 * The names both apps wire the public-reader key with: infra/global publishes them and food-service reads them.
 */
import { describe, expect, it } from 'vitest';

import { PUBLIC_READER_KEY_TAG, PUBLIC_READER_STAGE_TAG, publicReaderKeyParameter } from '../publicReaderKeyNames.js';

describe('public-reader key names', () => {
    it('names each parameter under the base stage', () => {
        expect(publicReaderKeyParameter('sandbox', 'jwks')).toBe('/kitchensink/sandbox/public-reader/jwks');
        expect(publicReaderKeyParameter('prod', 'signing-key-secret-arn')).toBe(
            '/kitchensink/prod/public-reader/signing-key-secret-arn',
        );
    });

    it('pins the two tags that the execution role condition matches', () => {
        expect(PUBLIC_READER_KEY_TAG).toStrictEqual({ key: 'kitchensink:key', value: 'public-reader-signing' });
        expect(PUBLIC_READER_STAGE_TAG).toBe('kitchensink:base-stage');
    });
});
