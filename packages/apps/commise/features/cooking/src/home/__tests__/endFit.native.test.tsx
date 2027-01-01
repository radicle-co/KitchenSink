import { render } from '@commise/ui/testing/tamagui';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResumeEnd } from '../ResumeCardParts.native.js';

const card = vi.hoisted(() => ({ width: 0 }));

vi.mock('@commise/ui/card-strip', () => ({ useCardWidth: () => card.width }));

const FULL = 'End this session and its timer';

describe('the words of "End this session" on an unavailable native card (D5, D213)', () => {
    afterEach(cleanup);

    it.each([
        { width: 334, shown: FULL, spoken: FULL },
        { width: 264, shown: 'End session', spoken: 'Short spoken' },
    ])('shows "$shown" on a card $width wide, spoken as it reads', ({ width, shown, spoken }) => {
        card.width = width;
        render(
            <ResumeEnd
                full={FULL}
                short="End session"
                shortSpoken="Short spoken"
                focusRequested={false}
                onPress={() => {}}
            />,
        );

        expect(screen.getByRole('button', { name: spoken }).textContent).toBe(shown);
    });
});
