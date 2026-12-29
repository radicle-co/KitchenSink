/**
 * The content digest through the package's `exports` map, with the platform's SHA-256.
 */
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { contentDigest } from '@kitchensink/recipe-core/step-writing/content-digest';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';

describe('the content digest of a recipe', () => {
    it('is the SHA-256 of its fixed form', () => {
        const language = parseOutputLanguage('fr');

        if (language === undefined) {
            throw new Error('not a language tag');
        }

        const digest = contentDigest(
            {
                language,
                steps: ['Mélanger "doucement".', 'Cuire 25 min.'],
                ingredients: [
                    {
                        quantity: { kind: 'exact', value: 2 },
                        unit: 'cup',
                        displayText: 'purée',
                        foodLookupId: 'lookup-0',
                        note: null,
                        preparation: null,
                    },
                ],
            },
            (input) => createHash('sha256').update(input, 'utf8').digest('hex'),
        );

        // `printf '%s' '<form>' | openssl dgst -sha256`; the form is in `contentDigest.test.ts`.
        expect(digest).toBe('6a8222e070295de40b19d19f5bc3bd2e3c9adcac1685165381af11d445bc84bf');
    });
});
