'use client';

/**
 * @module home/ResumeSection — Home's section of open dishes (`specs/008-cooking-mode`, Home cards). With none it
 * draws nothing, and stays to say what ended.
 *
 * @pattern Compound Component — the strip, its cards and its closing tile nest as plain children
 */
import { fillTemplate } from '@commise/i18n';
import { Button } from '@commise/ui/button';
import { CardStrip, CardStripItem, CardStripWide } from '@commise/ui/card-strip';
import { LiveRegion } from '@commise/ui/live-region';
import type { FC, ReactElement } from 'react';

import { FallbackResumeFace } from './FallbackResumeFace.js';
import { FullResumeFace } from './FullResumeFace.js';
import { GoneResumeCard } from './GoneResumeCard.js';
import { LoadingResumeFace } from './LoadingResumeFace.js';
import { OpenResumeCard } from './OpenResumeCard.js';
import type { ResumeCardProps } from './resumeCardProps.js';
import { ResumeOfflineNote } from './ResumeOfflineNote.js';
import { ResumeSectionFrame } from './ResumeSectionFrame.js';
import { useResumeSection, type ResumeSectionCard, type ResumeSectionInput } from './useResumeSection.js';

export interface ResumeSectionProps extends ResumeSectionInput {
    readonly recipeHref?: (recipeId: string) => string;
    readonly cookHref?: (recipeId: string) => string;
    readonly onOpenRecipe: (recipeId: string) => void;
    readonly onContinue: (recipeId: string) => void;
}

/** The card of the form the read is in. Pure. */
function cardOf(data: ResumeSectionCard, props: ResumeCardProps): ReactElement {
    const { card } = data;

    switch (card.kind) {
        case 'loading':
            return (
                <OpenResumeCard {...props}>
                    <LoadingResumeFace {...props} stepNumber={card.stepNumber} />
                </OpenResumeCard>
            );
        case 'fallback':
            return (
                <OpenResumeCard {...props}>
                    <FallbackResumeFace {...props} stepNumber={card.stepNumber} />
                </OpenResumeCard>
            );
        case 'full':
            return (
                <OpenResumeCard {...props} title={card.title}>
                    <FullResumeFace {...props} recipeId={data.recipeId} card={card} />
                </OpenResumeCard>
            );
        case 'unavailable':
            return <GoneResumeCard {...props} />;
    }
}

/**
 * @componentKind orchestration
 */
export const ResumeSection: FC<ResumeSectionProps> = ({ recipeHref, cookHref, onOpenRecipe, onContinue, ...input }) => {
    const { copy, cards, count, stripKey, offline, announcement, showAll, end, onFocusRequestHandled } =
        useResumeSection(input);

    return (
        <>
            <LiveRegion visuallyHidden politeness="polite" occurrence={announcement.occurrence}>
                {announcement.text}
            </LiveRegion>
            {count === 0 ? null : (
                <ResumeSectionFrame title={copy.title}>
                    {offline ? <ResumeOfflineNote message={copy.offline} /> : null}
                    <CardStrip key={stripKey} label={copy.title}>
                        {cards.map((data) => (
                            <CardStripItem key={data.recipeId}>
                                {cardOf(data, {
                                    data,
                                    ...(recipeHref === undefined ? {} : { recipeHref: recipeHref(data.recipeId) }),
                                    ...(cookHref === undefined ? {} : { cookHref: cookHref(data.recipeId) }),
                                    onOpenRecipe: () => {
                                        onOpenRecipe(data.recipeId);
                                    },
                                    onContinue: () => {
                                        onContinue(data.recipeId);
                                    },
                                    onEnd: () => {
                                        end(data.recipeId);
                                    },
                                    onFocusRequestHandled,
                                })}
                            </CardStripItem>
                        ))}
                        {count > cards.length ? (
                            <CardStripWide>
                                <Button
                                    variant="secondary"
                                    width="fill"
                                    onPress={showAll}
                                    accessibilityLabel={fillTemplate(copy.showAllA11y, { count })}
                                >
                                    {fillTemplate(copy.showAll, { count })}
                                </Button>
                            </CardStripWide>
                        ) : null}
                    </CardStrip>
                </ResumeSectionFrame>
            )}
        </>
    );
};

/** The widget contract loads a module's default export. */
export default ResumeSection;
