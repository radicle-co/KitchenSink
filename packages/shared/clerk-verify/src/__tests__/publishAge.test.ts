/**
 * 003B-FR-016 (T143): the signed age claim holds the age limit that the cook confirmed, and there is one limit, 16.
 */
import { describe, expect, it } from 'vitest';

import { parsePublishAgeMet } from '../publishAge.js';

describe('parsePublishAgeMet', () => {
    it('reads the limit 16 as met', () => {
        expect(parsePublishAgeMet(16)).toBe(true);
    });

    it.each([15, 17, 18, 16.5, '16', true, null, undefined, [16], {}])('reads %j as not met', (raw) => {
        expect(parsePublishAgeMet(raw)).toBe(false);
    });
});
