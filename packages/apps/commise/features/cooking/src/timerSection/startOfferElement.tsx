/**
 * @module startOfferElement — what stands where a step offers a timer, as elements.
 *
 * @pattern Factory — one switch over the offer; the parts take words and a press only
 */
import type { ReactElement } from 'react';

import { FirstTimerHint } from './FirstTimerHint.js';
import { StartButton } from './StartButton.js';
import { StartedLine } from './StartedLine.js';
import { startFit, type StartSpace } from './startFit.js';
import type { TimerSectionModel } from './useTimerSection.js';

/**
 * Start, the started or done line with the hint under it, or nothing.
 *
 * @param model - The mediator's offer, hint and Start.
 * @param space - The page and the recipe's steps.
 * @returns The elements, or `null` for a step with no time. Pure.
 */
export function startOfferElement(
    model: Pick<TimerSectionModel, 'offer' | 'hint' | 'start'>,
    space: StartSpace,
): ReactElement | null {
    const { offer, hint } = model;

    if (offer.kind === 'none') {
        return null;
    }

    const { words, glyph } = startFit(offer, space);

    if (offer.kind === 'start') {
        return <StartButton label={words} icon={glyph} refusal={offer.refusal} onPress={model.start} />;
    }

    return (
        <>
            <StartedLine words={words} spoken={offer.spoken} icon={glyph} />
            {hint === undefined ? null : <FirstTimerHint words={hint} />}
        </>
    );
}
