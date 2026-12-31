/**
 * @module page/ComingSteps (native) — the steps after the current one. A phone shows the next step and one line of the
 * one after it; a wider room flows every later step on.
 *
 * @pattern Policy — `pageLayout` decides which of the later steps are shown
 */
import { fillTemplate } from '@commise/i18n';
import { useMessages } from '@commise/i18n/react';
import { androidHyphenation, fitLine } from '@commise/ui/line-fit';
import { ScrollerText } from '@commise/ui/scroller-text';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { YStack } from 'tamagui';

import { useCookingRoom } from '../room/useCookingRoom.native.js';
import { pageEdges, pageLayout, textWidths } from './pageLayout.js';
import { pageMessages } from './pageMessages.js';
import type { ComingStepsProps } from './pageProps.js';
import type { ComingStepView } from './pageView.js';

interface BlockProps {
    readonly stepCount: number;
    readonly step: ComingStepView;
    readonly heading: string;
    readonly typeRole: 'body' | 'meta';
}

const Block: FC<BlockProps> = ({ step, heading, typeRole, stepCount }) => {
    const room = useCookingRoom();
    const width = textWidths(room, stepCount).coming;

    return (
        <YStack gap="$2">
            <ScrollerText typeRole="stepLabel" color="$inkMuted">
                <Text typeRole="stepLabel" color="$onActionSoft">
                    {fillTemplate(heading, { n: step.number })}
                </Text>
                {step.time === undefined ? null : ` · ${step.time}`}
            </ScrollerText>
            {/* The position is a line’s identity: two lines can hold the same words, and a step’s lines never move. */}
            {Array.from(step.lines.entries(), ([position, line]) => {
                const fitted = fitLine(line, width, typeRole, room.scale);

                return (
                    <ScrollerText
                        key={position}
                        // Heard by the cook's words, not by the drawn break points.
                        aria-label={line}
                        typeRole={fitted.typeRole}
                        color="$inkSoft"
                        android_hyphenationFrequency={androidHyphenation(fitted.text)}
                    >
                        {fitted.text}
                    </ScrollerText>
                );
            })}
        </YStack>
    );
};

/**
 * The coming steps.
 *
 * @componentKind orchestration
 */
export const ComingSteps: FC<ComingStepsProps> = ({ coming: { next, later, afterOnPhone }, stepCount, lastWords }) => {
    const copy = useMessages(pageMessages);
    const room = useCookingRoom();
    const { comingFlowsOn } = pageLayout(room, stepCount);
    const {
        coming: { start, end },
        column,
    } = pageEdges(room, stepCount);

    return (
        <YStack
            gap="$4"
            paddingStart={start}
            paddingEnd={end}
            paddingTop="$5"
            width={column}
            alignSelf={column === undefined ? undefined : 'center'}
        >
            {next === undefined ? null : (
                <Block stepCount={stepCount} step={next} heading={copy.thenStep} typeRole="body" />
            )}
            {comingFlowsOn
                ? later.map((step, index) => (
                      <Block
                          stepCount={stepCount}
                          key={step.number}
                          step={step}
                          heading={index === 0 ? copy.afterThat : copy.laterStep}
                          typeRole="meta"
                      />
                  ))
                : null}
            {comingFlowsOn || afterOnPhone === undefined ? null : (
                <Block stepCount={stepCount} step={afterOnPhone} heading={copy.afterThat} typeRole="meta" />
            )}
            {lastWords === undefined ? null : (
                <ScrollerText typeRole="body" color="$inkSoft">
                    {lastWords}
                </ScrollerText>
            )}
        </YStack>
    );
};
