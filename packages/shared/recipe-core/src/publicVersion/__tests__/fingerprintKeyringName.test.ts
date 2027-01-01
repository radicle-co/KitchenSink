import { describe, expect, it } from 'vitest';

import { fingerprintKeyringSecretName } from '../fingerprintKeyringName.js';

describe('fingerprintKeyringSecretName', () => {
    it.each(['prod', 'sandbox'])('names one keyring for the base stage %s', (baseStage) => {
        expect(fingerprintKeyringSecretName(baseStage)).toBe(`kitchensink-recipe-${baseStage}-fingerprint-keyring`);
    });
});
