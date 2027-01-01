import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResumeEnd } from '../ResumeCardParts.native.js';

const card = vi.hoisted(() => ({ width: 0, scale: 1 }));

vi.mock('@commise/ui/card-strip', () => ({ useCardWidth: () => card.width }));
vi.mock('@commise/ui/text', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/ui/text')>()),
    useTextScale: () => card.scale,
}));

const FULL = 'End this session and its timer';

describe('the words of "End this session" on an unavailable native card (D5, D213)', () => {
    afterEach(cleanup);

    it.each([
        { width: 334, scale: 1, shown: FULL, spoken: FULL },
        { width: 264, scale: 1, shown: 'End session', spoken: 'Short spoken' },
        { width: 120, scale: 1, shown: 'End', spoken: 'Short spoken' },
        // The strip's card at the largest text: the app's padding does not grow, so the words still fit one line (D214).
        { width: 264, scale: 2, shown: 'End session', spoken: 'Short spoken' },
    ])('shows "$shown" on a card $width wide at text $scale, spoken as it reads', ({ width, scale, shown, spoken }) => {
        Object.assign(card, { width, scale });
        render(
            <ResumeEnd
                full={FULL}
                short="End session"
                lastShort="End"
                shortSpoken="Short spoken"
                focusRequested={false}
                onPress={() => {}}
            />,
        );

        expect(screen.getByRole('button', { name: spoken }).textContent).toBe(shown);
    });
});
