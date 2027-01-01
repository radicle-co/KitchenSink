/**
 * @module cardStrip/cardStripContext — the width a native `CardStrip` gives its cards. The web strip provides none: a web
 * card reads its own width in CSS.
 */
import { createContext, useContext } from 'react';

export const CardWidthContext = createContext<number | undefined>(undefined);

/**
 * The width a label can count on: the card is at least this wide (a lone card of the strip is wider).
 *
 * @returns The width in dp on native; `undefined` on web and outside a strip.
 */
export function useCardWidth(): number | undefined {
    return useContext(CardWidthContext);
}
