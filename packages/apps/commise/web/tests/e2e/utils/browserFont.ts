/**
 * The browser's default (standard) font size, as a cook's text setting changes it. `html` rem and `rem` media queries
 * both follow it. `applyTextScale` (`textScale.ts`) styles the root element, which media queries do not see.
 */

/**
 * What {@link setBrowserFontSize} calls on a Playwright `Page`. The parameter is the narrow shape the function reads, so
 * a test double needs no cast. `newCDPSession` is a method, so that Playwright's own wider signature satisfies it, and
 * `P` is the page type itself, which the session is opened for.
 */
export interface CdpPage<P = never> {
    context(): {
        newCDPSession(page: P): Promise<{
            send(method: 'Page.setFontSizes', params: { fontSizes: { standard: number } }): Promise<unknown>;
        }>;
    };
}

/**
 * Set the default font size to `px`. Call it before a navigation, or wait for the page to take it.
 *
 * @sideEffect Changes a setting of the Chromium page, over a DevTools session.
 */
export async function setBrowserFontSize<P extends CdpPage<P>>(page: P, px: number): Promise<void> {
    const session = await page.context().newCDPSession(page);

    await session.send('Page.setFontSizes', { fontSizes: { standard: px } });
}
