/**
 * @module @commise/ui/sheet — the status bar icons over a full-screen sheet (#708, decisions/0174). The sheet's fill
 * reaches under the status bar, so a reversed (`inverse`) sheet needs the reverse of the icons the app's scheme draws.
 *
 * @pattern Policy — a pure rule that maps the sheet's tone and the system scheme to a status bar style.
 */
import type { StatusBarStyle } from 'react-native';

import type { SurfaceTone } from '../surfaceTone/surfaceTone.js';
import type { ColorSchemeName } from '../theme/themeFor.js';

/**
 * The status bar style a full-screen sheet asks for while it is open.
 *
 * @param tone - The surface the sheet paints.
 * @param scheme - The system's colour scheme.
 * @returns The reverse of the scheme's icons for an `inverse` sheet, and `undefined` for a `paper` sheet, which
 *     leaves the app's own style in force.
 */
export function sheetBarStyle(
    tone: Extract<SurfaceTone, 'paper' | 'inverse'>,
    scheme: ColorSchemeName,
): StatusBarStyle | undefined {
    switch (tone) {
        case 'paper':
            return undefined;
        case 'inverse':
            return scheme === 'dark' ? 'dark-content' : 'light-content';
    }
}
