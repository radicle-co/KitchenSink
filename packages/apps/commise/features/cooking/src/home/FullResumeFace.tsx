'use client';

/**
 * @module home/FullResumeFace — the face of a read recipe.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { useMessages } from '@commise/i18n/react';
import { RecipeCover } from '@commise/ui/recipe-cover';
import { fillTemplate } from '@commise/i18n';
import type { FC } from 'react';

import { homeResumeMessages } from './messages.js';
import { ResumeCardName } from './ResumeCardName.js';
import { ResumeCardPressablePhoto } from './ResumeCardPressablePhoto.js';
import type { CardOf, ResumeFaceProps } from './resumeCardProps.js';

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
