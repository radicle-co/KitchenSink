/**
 * The upgrade nudge's two footer actions on `DialogActions` hold one line per label at 400 (KTD-3 of the sheet footer
 * plan, C2), on web and mobile alike: the same words, the same button. The smallest threshold at which "Maybe later"
 * and "See plans" fit at +35%, measured with the button label role.
 */
import { describe, expect, it } from 'vitest';

import { homeMessages, NUDGE_FOOTER } from '@commise/features-core/home';
import { resolveMessages } from '@commise/i18n';
import { smallestFit } from '@commise/ui/testing/footer-fit';

const { nudge } = resolveMessages(homeMessages, 'en');

describe('the upgrade nudge footer', () => {
    // The shipped layout, pinned as literals: both nudge tests read it from `NUDGE_FOOTER`, so only this test notices
    // a changed share mode. Mutation: set `shares: 'equal'` and the buttons stop being as wide as their labels.
    it('keeps each action as wide as its label, from 400', () => {
        expect(NUDGE_FOOTER).toStrictEqual({ sideBySideFrom: 400, shares: 'content' });
    });

    it('sits on the smallest threshold that fits the pair at +35%', () => {
        expect(
            smallestFit(
                [
                    { label: nudge.dismiss, glyph: true },
                    { label: nudge.upgrade, glyph: true },
                ],
                'content',
            ),
        ).toBe(NUDGE_FOOTER.sideBySideFrom);
    });
});
