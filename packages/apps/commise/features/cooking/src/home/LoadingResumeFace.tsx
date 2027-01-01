'use client';

/**
 * @module home/LoadingResumeFace — the face while the recipe is read.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import { useMessages } from '@commise/i18n/react';
import { fillTemplate } from '@commise/i18n';
import type { FC } from 'react';

import { homeResumeMessages } from './messages.js';
import { ResumeCardNoPhoto } from './ResumeCardNoPhoto.js';
import { ResumeCardPendingName } from './ResumeCardPendingName.js';
import { ResumeCardPhoto } from './ResumeCardPhoto.js';
import type { ResumeFaceProps } from './resumeCardProps.js';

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
