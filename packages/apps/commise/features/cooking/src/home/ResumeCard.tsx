'use client';

/**
 * @module home/ResumeCard — one dish's card: the shared parts of a card that can be continued, its face while the recipe is
 * being read, unread or read, and the unavailable card. The section chooses.
 *
 * @pattern Compound Component — a face nests its photo and name in the shared parts as plain children
 */
import { useMessages } from '@commise/i18n/react';
import { ActionMenu } from '@commise/ui/action-menu';
import { RecipeCover } from '@commise/ui/recipe-cover';
import { fillTemplate } from '@commise/i18n';
import type { FC, ReactNode } from 'react';

import type { HomeCard } from './homeCard.js';
import { homeResumeMessages } from './messages.js';
import {
    ResumeCardFooter,
    ResumeCardFrame,
    ResumeCardGone,
    ResumeCardMenuSlot,
    ResumeCardName,
    ResumeCardNoPhoto,
    ResumeCardPendingName,
    ResumeCardPhoto,
    ResumeCardPressablePhoto,
    ResumeCardTimer,
    ResumeContinue,
    ResumeEnd,
} from './ResumeCardParts.js';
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

type CardOf<Kind extends HomeCard['kind']> = Extract<HomeCard, { readonly kind: Kind }>;

/**
 * A card that can be continued: its menu, its face, the timer and "Continue". One component for every face, so the card's
 * controls and the focus on them stay when the read answers.
 *
 * @componentKind orchestration
 */
export const OpenResumeCard: FC<ResumeCardProps & { readonly title?: string; readonly children: ReactNode }> = ({
    data: { timer, endLabel, focusRequested },
    title,
    cookHref,
    onContinue,
    onEnd,
    onFocusRequestHandled,
    children,
}) => {
    const copy = useMessages(homeResumeMessages);
    const named = (template: string, unnamed: string): string =>
        title === undefined ? unnamed : fillTemplate(template, { recipe: title });

    return (
        <ResumeCardFrame>
            <ResumeCardMenuSlot>
                <ActionMenu
                    appearance="disc"
                    triggerLabel={named(copy.actionsA11y, copy.actionsA11yUnnamed)}
                    title={title ?? copy.unnamed}
                    closeLabel={copy.close}
                    items={[]}
                    destructiveItem={{ id: 'end', label: endLabel, onSelect: onEnd }}
                    focusRequested={focusRequested}
                    onFocusRequestHandled={onFocusRequestHandled}
                />
            </ResumeCardMenuSlot>
            {children}
            {timer === undefined ? null : <ResumeCardTimer timer={timer} />}
            <ResumeCardFooter>
                <ResumeContinue
                    href={cookHref}
                    onPress={onContinue}
                    accessibilityLabel={named(copy.continueA11y, copy.continueA11yUnnamed)}
                    full={copy.continueCooking}
                    short={copy.continueShort}
                />
            </ResumeCardFooter>
        </ResumeCardFrame>
    );
};

/** What each face of a card is drawn from, beside its recipe's facts. */
export type ResumeFaceProps = Pick<ResumeCardProps, 'recipeHref' | 'onOpenRecipe'>;

/**
 * The recipe is being read.
 *
 * @componentKind orchestration
 */
export const LoadingResumeFace: FC<ResumeFaceProps & { readonly stepNumber: number }> = ({
    stepNumber,
    recipeHref,
    onOpenRecipe,
}) => {
    const copy = useMessages(homeResumeMessages);

    return (
        <>
            <ResumeCardPhoto>
                <ResumeCardNoPhoto />
            </ResumeCardPhoto>
            <ResumeCardPendingName
                href={recipeHref}
                onPress={onOpenRecipe}
                label={copy.unnamed}
                step={fillTemplate(copy.stepOnly, { n: stepNumber })}
            />
        </>
    );
};

/**
 * The recipe cannot be read now.
 *
 * @componentKind orchestration
 */
export const FallbackResumeFace: FC<ResumeFaceProps & { readonly stepNumber: number }> = ({
    stepNumber,
    recipeHref,
    onOpenRecipe,
}) => {
    const copy = useMessages(homeResumeMessages);

    return (
        <>
            <ResumeCardPressablePhoto onPress={onOpenRecipe}>
                <ResumeCardNoPhoto />
            </ResumeCardPressablePhoto>
            <ResumeCardName
                href={recipeHref}
                onPress={onOpenRecipe}
                name={copy.unnamed}
                step={fillTemplate(copy.stepOnly, { n: stepNumber })}
            />
        </>
    );
};

/**
 * The recipe is read.
 *
 * @componentKind orchestration
 */
export const FullResumeFace: FC<ResumeFaceProps & { readonly recipeId: string; readonly card: CardOf<'full'> }> = ({
    recipeId,
    card: { title, photoUrl, cuisine, stepNumber, stepCount },
    recipeHref,
    onOpenRecipe,
}) => {
    const copy = useMessages(homeResumeMessages);

    return (
        <>
            <ResumeCardPressablePhoto onPress={onOpenRecipe}>
                <RecipeCover
                    recipeId={recipeId}
                    title={title}
                    aspect="card"
                    {...(photoUrl === undefined ? {} : { photoUrl })}
                    {...(cuisine === undefined ? {} : { cuisine })}
                />
            </ResumeCardPressablePhoto>
            <ResumeCardName
                href={recipeHref}
                onPress={onOpenRecipe}
                name={title}
                step={
                    stepCount === undefined
                        ? fillTemplate(copy.stepOnly, { n: stepNumber })
                        : fillTemplate(copy.step, { n: stepNumber, m: stepCount })
                }
            />
        </>
    );
};

/**
 * The recipe can no longer be cooked: only End is left.
 *
 * @componentKind orchestration
 */
export const GoneResumeCard: FC<ResumeCardProps> = ({
    data: { endLabel, shortEnd, focusRequested },
    onEnd,
    onFocusRequestHandled,
}) => {
    const copy = useMessages(homeResumeMessages);

    return (
        <ResumeCardFrame>
            <ResumeCardPhoto>
                <ResumeCardNoPhoto />
            </ResumeCardPhoto>
            <ResumeCardGone name={copy.unnamed} line={copy.unavailable} />
            <ResumeCardFooter>
                <ResumeEnd
                    full={endLabel}
                    short={shortEnd.label}
                    lastShort={shortEnd.lastLabel}
                    shortSpoken={shortEnd.accessibilityLabel}
                    onPress={onEnd}
                    focusRequested={focusRequested}
                    onFocusRequestHandled={onFocusRequestHandled}
                />
            </ResumeCardFooter>
        </ResumeCardFrame>
    );
};
