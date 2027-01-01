import type { HomeCard } from './homeCard.js';
import type { ResumeSectionCard } from './useResumeSection.js';

export interface ResumeCardProps {
    readonly data: ResumeSectionCard;
    readonly recipeHref?: string;
    readonly cookHref?: string;
    readonly onOpenRecipe: () => void;
    readonly onContinue: () => void;
    readonly onEnd: () => void;
    readonly onFocusRequestHandled: () => void;
}

export type CardOf<Kind extends HomeCard['kind']> = Extract<HomeCard, { readonly kind: Kind }>;

/** What each face of a card is drawn from, beside its recipe's facts. */
export type ResumeFaceProps = Pick<ResumeCardProps, 'recipeHref' | 'onOpenRecipe'>;

/** A link, or a button where there is no address, that goes where the card goes. Native has no address. */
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
