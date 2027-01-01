'use client';

import { useMessages } from '@commise/i18n/react';
import { fillTemplate } from '@commise/i18n';
import type { FC } from 'react';

import { homeResumeMessages } from './messages.js';
import { ResumeCardName } from './ResumeCardName.js';
import { ResumeCardNoPhoto } from './ResumeCardNoPhoto.js';
import { ResumeCardPressablePhoto } from './ResumeCardPressablePhoto.js';
import type { ResumeFaceProps } from './resumeCardProps.js';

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
