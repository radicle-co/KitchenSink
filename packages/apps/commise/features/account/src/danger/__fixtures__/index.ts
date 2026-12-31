/**
 * `make*` fixture factories for the account danger-zone tests (CODING_STANDARDS §7). Each accepts a
 * `Partial` override and returns a complete object.
 */
import type { AccountEraseDialogProps, DonatableRecipe } from '../model.js';

/**
 * Build a {@link DonatableRecipe} for the donate election, with sensible defaults.
 *
 * @param overrides - Fields to override on the default recipe.
 * @returns A complete donatable recipe.
 */
export function makeDonatableRecipe(overrides: Partial<DonatableRecipe> = {}): DonatableRecipe {
    return {
        id: 'rec-1',
        title: 'Weeknight Ramen',
        ...overrides,
    };
}

/**
 * The dialog's destructive action, refused and idle unless overridden.
 *
 * @param overrides - Fields to override.
 * @returns A complete confirm state.
 */
export function makeConfirm(
    overrides: Partial<AccountEraseDialogProps['confirm']> = {},
): AccountEraseDialogProps['confirm'] {
    return { disabled: true, busy: false, onPress: () => undefined, ...overrides };
}

/**
 * The dialog's Cancel, allowed unless overridden.
 *
 * @param overrides - Fields to override.
 * @returns A complete cancel state.
 */
export function makeCancel(
    overrides: Partial<AccountEraseDialogProps['cancel']> = {},
): AccountEraseDialogProps['cancel'] {
    return { disabled: false, onPress: () => undefined, ...overrides };
}

/**
 * A failure as the flow states it: the line that is seen, and the same line heard.
 *
 * @param line - The words of the failure.
 * @returns The two dialog props.
 */
export function makeFailure(line: string): Required<Pick<AccountEraseDialogProps, 'errorLine' | 'alert'>> {
    return { errorLine: line, alert: { line, occurrence: 1 } };
}
