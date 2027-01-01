/** Covers the card, and draws the focus ring round all of it. */
export const STRETCH =
    'after:absolute after:inset-0 after:rounded-lg after:content-[""] focus-visible:outline-none ' +
    'focus-visible:after:outline focus-visible:after:outline-[3px] focus-visible:after:outline-ink';

export const NAME = 'font-display text-lg font-semibold leading-6 text-ink [overflow-wrap:anywhere]';

export const STEP = 'text-body-sm text-ink-muted';

/** A link, or a button where there is no address, that goes where the card goes. */
export interface ResumeNavigation {
    readonly href: string | undefined;
    readonly onPress: () => void;
}

/** The one button of an unavailable card. */
export interface ResumeEndProps {
    readonly full: string;
    readonly short: string;
    /** Only where `short` does not fit (D214). */
    readonly lastShort: string;
    /** What a screen reader hears while a short form shows. It holds its words (WCAG 2.5.3). */
    readonly shortSpoken: string;
    readonly focusRequested: boolean;
    readonly onFocusRequestHandled?: () => void;
    readonly onPress: () => void;
}
