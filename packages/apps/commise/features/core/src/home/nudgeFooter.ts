import type { DialogActionsProps } from '@commise/ui/dialog-actions';

/**
 * The upgrade nudge's footer layout, shared by the web and mobile nudge and the tests that measure it: the two actions
 * sit on `DialogActions` at this threshold, each as wide as its label. The smallest threshold at which the English
 * pair holds one line each at +35% label growth is 400.
 */
export const NUDGE_FOOTER = { sideBySideFrom: 400, shares: 'content' } as const satisfies Pick<
    DialogActionsProps,
    'sideBySideFrom' | 'shares'
>;
