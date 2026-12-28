import type { TypeRole } from '@commise/ui/tokens/typography';

import type { CookingLineRowProps } from './cookingViewProps.js';

/**
 * The type of each line of a step, in the one place both platforms read it: the focus line is the `readingLarge` role
 * (Inter regular, a reading role and not a heading) and every other line is `readingBody`.
 *
 * `nativeTypeRole` names the native type role; `webClassName` is its web counterpart, written as a complete class literal
 * because Tailwind builds only class text it can find in a scanned file. The web size class is `text-` plus the kebab-case
 * of the native role, and a test pins that pairing for every entry so the two cannot drift. A row passes the native role
 * to its check box too, so the box and its slot are drawn for the text they label. `satisfies` keeps a misspelt role from
 * compiling.
 */
export const LINE_TYPE = {
    focus: {
        nativeTypeRole: 'readingLarge',
        webClassName: 'text-reading-large',
        // 8 em of column, plus the row's padding (1rem), the box (1.375rem) and the gap (.75rem). The same sum is what a hanging
        // row's words lose to it, so the step down counts it (`--cooking-inset`).
        webHangingClassName:
            '@min-[calc(8em_+_3.125rem)]:[--cooking-inset:3.125rem] @min-[calc(8em_+_3.125rem)]:flex @min-[calc(8em_+_3.125rem)]:gap-3 @min-[calc(8em_+_3.125rem)]:[&>:first-child]:me-0',
    },
    other: {
        nativeTypeRole: 'readingBody',
        webClassName: 'text-reading-body',
        // The same, with this role's 1.125rem box.
        webHangingClassName:
            '@min-[calc(8em_+_2.875rem)]:flex @min-[calc(8em_+_2.875rem)]:gap-3 @min-[calc(8em_+_2.875rem)]:[&>:first-child]:me-0',
    },
} as const satisfies Readonly<
    Record<
        CookingLineRowProps['emphasis'],
        { readonly nativeTypeRole: TypeRole; readonly webClassName: string; readonly webHangingClassName: string }
    >
>;

/** The focus line's type, for the screens that set only that line. */
export const FOCUS_LINE_TYPE = LINE_TYPE.focus;
