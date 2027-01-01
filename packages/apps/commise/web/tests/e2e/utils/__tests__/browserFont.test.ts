import { describe, expect, it, vi } from 'vitest';

import { setBrowserFontSize, type CdpPage } from '../browserFont';

/**
 * The browser's own default font size, as a cook's text setting changes it. A `rem` media query follows it, which a
 * style on the root element does not reach.
 */
describe('setBrowserFontSize', () => {
    it('sends the size as the standard font, over a session opened for that page', async () => {
        const send = vi.fn(() => Promise.resolve());
        const newCDPSession = vi.fn(() => Promise.resolve({ send }));
        const page: CdpPage<unknown> = { context: () => ({ newCDPSession }) };

        await setBrowserFontSize(page, 32);

        expect(newCDPSession).toHaveBeenCalledWith(page);
        expect(send).toHaveBeenCalledWith('Page.setFontSizes', { fontSizes: { standard: 32 } });
    });
});
