/**
 * The erase dialog's two footer actions on `DialogActions` hold one line per label at 400 (KTD-3 of the sheet footer
 * plan, C2): the smallest threshold at which "Cancel" and "Erase" fit at +35%, measured with the button label role.
 */
import { describe, expect, it } from 'vitest';

import { resolveMessages } from '@commise/i18n';
import { smallestFit } from '@commise/ui/testing/footer-fit';

import { accountDangerMessages } from '../messages.js';

const { erase } = resolveMessages(accountDangerMessages, 'en');

describe('the erase dialog footer', () => {
    it('sits on the smallest threshold that fits Cancel and Erase at +35%', () => {
        expect(
            smallestFit(
                [
                    { label: erase.cancel, glyph: true },
                    { label: erase.confirm, glyph: true },
                ],
                'content',
            ),
        ).toBe(400);
    });
});
