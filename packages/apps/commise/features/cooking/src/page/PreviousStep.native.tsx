/**
 * @module page/PreviousStep (native) — the step before, small and ticked, above the current step (desktop widths).
 *
 * @pattern Policy — `pageLayout` gives the margin of a recipe by its step count
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { gapFor } from '@commise/ui/gap';
import { Icon } from '@commise/ui/icon';
import { androidHyphenation, fitLine } from '@commise/ui/line-fit';
import { ScrollerText } from '@commise/ui/scroller-text';
import { typeRole } from '@commise/ui/typography';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageEdges, textWidths } from './pageLayout.js';
import { pageMessages } from './pageMessages.js';
import type { PreviousStepProps } from './pageProps.js';

/**
 * The step before: its first line, so the current step leads (R1).
 *
 * @componentKind orchestration
 */
export const PreviousStep: FC<PreviousStepProps> = ({ step, stepCount }) => {
    const copy = useMessages(pageMessages);
    const room = useCookingRoom();
    const {
        now: { start, end },
        number,
    } = pageEdges(room, stepCount);
    const fitted = fitLine(step.lines.slice(0, 1).join(' '), textWidths(room, stepCount).now, 'body', room.scale);

    return (
        <YStack
            paddingStart={start}
            paddingEnd={end}
            paddingBottom={gapFor('section', typeRole.stepText.lineHeight * room.scale)}
        >
            {/* As high as the first line, so the tick stands on its middle. */}
            <YStack
                position="absolute"
                top={0}
                start={number}
                height={typeRole[fitted.typeRole].lineHeight * room.scale}
                justifyContent="center"
            >
                <Icon name="check" size={16} tone="inkMuted" />
            </YStack>
            <ScrollerText
                typeRole={fitted.typeRole}
                color="$inkMuted"
                aria-label={`${fillTemplate(copy.laterStep, { n: step.number })} ${step.lines.slice(0, 1).join(' ')}`}
                android_hyphenationFrequency={androidHyphenation(fitted.text)}
            >
                {fitted.text}
            </ScrollerText>
        </YStack>
    );
};
