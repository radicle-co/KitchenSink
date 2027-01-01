'use client';

/**
 * @module home/ResumeSection — Home's web section of open dishes (`specs/008-cooking-mode`, Home cards). With none it
 * draws nothing, and stays to say what ended.
 *
 * @pattern Compound Component — the strip, its cards and its closing tile nest as plain children
 */
import { Button } from '@commise/ui/button';
import { CardStrip, CardStripItem, CardStripWide } from '@commise/ui/card-strip';
import { LiveRegion } from '@commise/ui/live-region';
import type { FC } from 'react';

import { ResumeCard } from './ResumeCard.js';
import { useResumeSection, type ResumeSectionInput } from './useResumeSection.js';

export interface ResumeSectionProps extends ResumeSectionInput {
    readonly recipeHref?: (recipeId: string) => string;
    readonly cookHref?: (recipeId: string) => string;
    readonly onOpenRecipe: (recipeId: string) => void;
    readonly onContinue: (recipeId: string) => void;
}

/** @componentKind orchestration */
export const ResumeSection: FC<ResumeSectionProps> = ({ recipeHref, cookHref, onOpenRecipe, onContinue, ...input }) => {
    const { copy, cards, count, stripKey, offline, announcement, showAll, end, onFocusRequestHandled } =
        useResumeSection(input);

    return (
        <>
            <LiveRegion visuallyHidden politeness="polite" occurrence={announcement.occurrence}>
                {announcement.text}
            </LiveRegion>
            {count === 0 ? null : (
                <section aria-label={copy.title} className="flex flex-col gap-4">
                    <h2 className="text-section-title text-ink">{copy.title}</h2>
                    {offline ? (
                        <p
                            role="status"
                            className="rounded-[0.875rem] bg-surface-muted px-4 py-3 text-body-sm text-ink"
                        >
                            {copy.offline}
                        </p>
                    ) : null}
                    <CardStrip key={stripKey} label={copy.title}>
                        {cards.map((data) => (
                            <CardStripItem key={data.recipeId}>
                                <ResumeCard
                                    data={data}
                                    {...(recipeHref === undefined ? {} : { recipeHref: recipeHref(data.recipeId) })}
                                    {...(cookHref === undefined ? {} : { cookHref: cookHref(data.recipeId) })}
                                    onOpenRecipe={() => {
                                        onOpenRecipe(data.recipeId);
                                    }}
                                    onContinue={() => {
                                        onContinue(data.recipeId);
                                    }}
                                    onEnd={() => {
                                        end(data.recipeId);
                                    }}
                                    onFocusRequestHandled={onFocusRequestHandled}
                                />
                            </CardStripItem>
                        ))}
                        {count > cards.length ? (
                            <CardStripWide>
                                <Button
                                    variant="secondary"
                                    width="fill"
                                    onPress={showAll}
                                    accessibilityLabel={copy.showAllA11y.replace('{count}', String(count))}
                                >
                                    {copy.showAll.replace('{count}', String(count))}
                                </Button>
                            </CardStripWide>
                        ) : null}
                    </CardStrip>
                </section>
            )}
        </>
    );
};
