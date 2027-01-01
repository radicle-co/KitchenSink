'use client';

/**
 * @module home/ResumeCard — which parts one dish's card is made of: unavailable, read, being read or unread.
 *
 * @pattern Factory Method — the card's closed `kind` chooses the parts
 */
import { useMessages } from '@commise/i18n/react';
import { ActionMenu } from '@commise/ui/action-menu';
import { Button } from '@commise/ui/button';
import { RecipeCover } from '@commise/ui/recipe-cover';
import type { FC } from 'react';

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
    ResumeCardTimer,
    ResumeContinue,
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

/** @componentKind orchestration */
export const ResumeCard: FC<ResumeCardProps> = ({
    data,
    recipeHref,
    cookHref,
    onOpenRecipe,
    onContinue,
    onEnd,
    onFocusRequestHandled,
}) => {
    const copy = useMessages(homeResumeMessages);
    const { recipeId, card, title, photoUrl, cuisine, timer, endLabel, shortEnd, focusRequested } = data;

    if (card.kind === 'unavailable') {
        return (
            <ResumeCardFrame>
                <ResumeCardPhoto>
                    <ResumeCardNoPhoto />
                </ResumeCardPhoto>
                <ResumeCardGone name={copy.unnamed} line={copy.unavailable} />
                <ResumeCardFooter>
                    <Button
                        variant="secondary"
                        onPress={onEnd}
                        accessibilityLabel={shortEnd.accessibilityLabel}
                        focusRequested={focusRequested}
                        onFocusRequestHandled={onFocusRequestHandled}
                    >
                        {shortEnd.label}
                    </Button>
                </ResumeCardFooter>
            </ResumeCardFrame>
        );
    }

    const navigation = { href: recipeHref, onPress: onOpenRecipe };
    const step =
        card.kind === 'full' && card.stepCount !== undefined
            ? copy.step.replace('{n}', String(card.stepNumber)).replace('{m}', String(card.stepCount))
            : copy.stepOnly.replace('{n}', String(card.stepNumber));

    return (
        <ResumeCardFrame>
            <ResumeCardMenuSlot>
                <ActionMenu
                    appearance="disc"
                    triggerLabel={
                        title === undefined ? copy.actionsA11yUnnamed : copy.actionsA11y.replace('{recipe}', title)
                    }
                    title={title ?? copy.unnamed}
                    closeLabel={copy.close}
                    items={[]}
                    destructiveItem={{ id: 'end', label: endLabel, onSelect: onEnd }}
                    focusRequested={focusRequested}
                    onFocusRequestHandled={onFocusRequestHandled}
                />
            </ResumeCardMenuSlot>
            <ResumeCardPhoto onPress={onOpenRecipe}>
                {title === undefined ? (
                    <ResumeCardNoPhoto />
                ) : (
                    <RecipeCover
                        recipeId={recipeId}
                        title={title}
                        aspect="card"
                        {...(photoUrl === undefined ? {} : { photoUrl })}
                        {...(cuisine === undefined ? {} : { cuisine })}
                    />
                )}
            </ResumeCardPhoto>
            {card.kind === 'loading' ? (
                <ResumeCardPendingName {...navigation} label={copy.unnamed} step={step} />
            ) : (
                <ResumeCardName {...navigation} name={title ?? copy.unnamed} step={step} />
            )}
            {timer === undefined ? null : <ResumeCardTimer timer={timer} />}
            <ResumeCardFooter>
                <ResumeContinue
                    href={cookHref}
                    onPress={onContinue}
                    accessibilityLabel={
                        title === undefined ? copy.continueA11yUnnamed : copy.continueA11y.replace('{recipe}', title)
                    }
                    full={copy.continueCooking}
                    short={copy.continueShort}
                />
            </ResumeCardFooter>
        </ResumeCardFrame>
    );
};
