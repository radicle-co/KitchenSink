/**
 * Whether a cook may create a paste import.
 *
 * DESIGN PATTERN: **Specification** — one pure predicate over the deploy-time switch and the caller's signed scopes. Every
 * value of the switch that is not `open` or `granted` answers no.
 *
 * @pattern Specification
 */

/** The states of the paste switch (`IMPORT_PASTE_MODE`). `closed` is the default. */
export const PASTE_IMPORT_MODES = ['closed', 'granted', 'open'] as const;

/** One state of the paste switch. */
export type PasteImportMode = (typeof PASTE_IMPORT_MODES)[number];

/** The scope a token's signed `public_metadata` must hold while the switch is `granted`. */
export const PASTE_IMPORT_SCOPE = 'recipes:import:paste';

/**
 * @param mode - The stage's switch.
 * @param grantedScopes - The verified caller's scopes and permissions.
 * @returns Whether a paste may be created. Pure.
 */
export function pasteImportAllowed(mode: PasteImportMode, grantedScopes: readonly string[]): boolean {
    switch (mode) {
        case 'open':
            return true;
        case 'granted':
            return grantedScopes.includes(PASTE_IMPORT_SCOPE);
        case 'closed':
            return false;
    }
}
