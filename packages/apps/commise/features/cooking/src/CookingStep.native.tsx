/**
 * @module CookingStep — a cooking step's body on native: a region named by the place, holding the step
 * track, the collapsed record of ticked lines with Show, the "Line n of N" overline (absent for a one-line step), the
 * focus line, the "Then" lines, and, once every line is ticked, Up next (the next step's first line at the focus size,
 * then its other lines), in that reading order. The preview of the next step is not here: it is pinned in the foot.
 *
 * Which line is the focus and which are ticked is decided by the screen from cooking-core's line ticks; it draws
 * what it is handed and reports presses. The track is decoration: the place in the top bar says the same thing, so it is
 * hidden from assistive tech. Up next is read-only text, never a control.
 *
 * It also fits each line to the row width it reads from the device (CL-651): the row that draws it (hanging or inline
 * box), the role, and where a word too wide may break.
 *
 * @pattern Strategy — `fitRow` picks which line row is composed
 */
import { Button } from '@commise/ui/button';
import { fitLine, fitRow } from '@commise/ui/line-fit';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { styled, XStack, YStack } from 'tamagui';

import { LINE_GAP, STEP_GUTTER } from './cookingLayout.js';
import { CookingLineRow } from './CookingLineRow.native.js';
import { CookingLineRowInline } from './CookingLineRowInline.native.js';
import { LineCheckbox } from './LineCheckbox.native.js';
import type { CookingLineView, CookingStepProps } from './cookingViewProps.js';
import { LINE_TYPE } from './focusLineType.js';
import { useCookingLineFit } from './useCookingLineFit.native.js';

/** Where a step sits against the current one. */
type SegmentState = 'done' | 'now' | 'later';

/** One segment of the step track: its colour says done, now or later. */
const Segment = styled(YStack, {
    name: 'CookingStepSegment',
    flex: 1,
    height: 4,
    borderRadius: '$full',
    variants: {
        state: {
            done: { backgroundColor: '$inkMuted' },
            now: { backgroundColor: '$hereBar' },
            later: { backgroundColor: '$lineDivider' },
        } satisfies Record<SegmentState, object>,
    } as const,
});

/** Where a step (1-based) sits against the current one. Pure. */
function segmentState(step: number, current: number): SegmentState {
    if (step < current) {
        return 'done';
    }

    return step === current ? 'now' : 'later';
}

/** Native's props: the shared ones, plus the screen's request that the focus line takes the screen-reader cursor. */
export type NativeCookingStepProps = CookingStepProps & {
    readonly focusRequested?: boolean;
    readonly onFocusHandled?: () => void;
};

/**
 * The native step body.
 *
 * @componentKind orchestration
 */
export const CookingStep: FC<NativeCookingStepProps> = ({
    label,
    track,
    lineOf,
    ticked,
    focus,
    then,
    upNext,
    children,
    focusRequested = false,
    onFocusHandled,
}) => {
    const { rowWidth, textScale } = useCookingLineFit();
    const fit = (text: string, emphasis: 'focus' | 'other') =>
        fitLine(text, rowWidth, LINE_TYPE[emphasis].nativeTypeRole, textScale);

    const rowOf = (line: CookingLineView, emphasis: 'focus' | 'other') => {
        const fitted = fitRow(line.text, rowWidth, LINE_TYPE[emphasis].nativeTypeRole, textScale, LINE_GAP.px);
        const Layout = fitted.hanging ? CookingLineRow : CookingLineRowInline;

        return (
            <LineCheckbox
                // The focus slot keeps one key, so its checkbox stays mounted as the focus moves.
                key={emphasis === 'focus' ? 'focus' : line.key}
                line={line}
                {...(emphasis === 'focus' ? { focusRequested, onFocusHandled } : {})}
            >
                <Layout checked={line.checked} typeRole={fitted.typeRole} drawnText={fitted.text} />
            </LineCheckbox>
        );
    };

    const lead = upNext === undefined ? undefined : fit(upNext.lead, 'focus');

    return (
        <YStack
            role="region"
            aria-label={label}
            collapsable={false}
            gap="$4"
            paddingHorizontal={STEP_GUTTER.token}
            paddingVertical="$3"
        >
            <XStack testID="cooking-step-track" aria-hidden gap="$1">
                {Array.from({ length: track.total }, (_, index) => (
                    <Segment key={index} state={segmentState(index + 1, track.position)} />
                ))}
            </XStack>
            {ticked === undefined ? null : (
                <YStack gap="$2">
                    <XStack alignItems="center" gap="$2" flexWrap="wrap">
                        <Text typeRole="meta" color="$inkMuted">
                            {ticked.summary}
                        </Text>
                        <Button variant="ghost" size="md" expanded={ticked.expanded} onPress={ticked.show.onPress}>
                            {ticked.show.label}
                        </Button>
                    </XStack>
                    {ticked.expanded ? ticked.lines.map((line) => rowOf(line, 'other')) : null}
                </YStack>
            )}
            {lineOf === undefined ? null : (
                <Text typeRole="meta" color="$inkMuted">
                    {lineOf}
                </Text>
            )}
            {focus === undefined ? null : rowOf(focus, 'focus')}
            {then.map((line) => rowOf(line, 'other'))}
            {children}
            {upNext === undefined || lead === undefined ? null : (
                <YStack gap="$2" paddingTop="$2">
                    <Text typeRole="label" color="$actionText">
                        {upNext.overline}
                    </Text>
                    <Text typeRole={lead.typeRole} color="$ink">
                        {lead.text}
                    </Text>
                    {upNext.rest.map((text, index) => (
                        // The next step's later lines in order; their index is their identity within Up next.
                        <Text key={`${String(index)}:${text}`} typeRole="readingBody" color="$ink">
                            {fit(text, 'other').text}
                        </Text>
                    ))}
                </YStack>
            )}
        </YStack>
    );
};
