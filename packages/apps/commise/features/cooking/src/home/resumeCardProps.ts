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
