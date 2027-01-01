/**
 * @module home/ResumeCardParts — the native parts of a Home cooking card (`specs/008-cooking-mode`, Home cards), with the
 * names and props of the web ones, so one orchestrator composes both. A native link cannot cover the card, so the photo
 * and the name each open the recipe.
 *
 * Styled with Tamagui (ADR-0080).
 *
 * @pattern Compound Component — the parts nest in the frame as plain children
 */
import { Button } from '@commise/ui/button';
import { nativeButtonLabel } from '@commise/ui/button-chrome';
import { useCardWidth } from '@commise/ui/card-strip';
import { Elevated } from '@commise/ui/elevation';
import { Icon } from '@commise/ui/icon';
import { PressScale } from '@commise/ui/press-scale';
import { Text, useTextScale } from '@commise/ui/text';
import { nativeTokens } from '@commise/ui/native';
import type { FC, ReactNode } from 'react';
import { styled, XStack, YStack } from 'tamagui';

import { TimerLine } from '../timerSection/TimerLine.js';
import type { ResumeTimerView } from './resumeTimerView.js';

/** What stands beside the button in the card's width: the card's border and padding and the footer's margins. */
const BESIDE_BUTTON = 2 * (1 + 6 + 10);

const Frame = styled(Elevated, {
    name: 'ResumeCardFrame',
    flexGrow: 1,
    backgroundColor: '$paper',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '$lineDivider',
    padding: 6,
    paddingBottom: 16,
});

const Name = styled(Text, { name: 'ResumeCardName', fontFamily: nativeTokens.fontFace.display.semibold });

const Block = styled(YStack, { name: 'ResumeCardBlock', marginHorizontal: 10, marginTop: 12 });

const Bone = styled(YStack, {
    name: 'ResumeCardBone',
    height: 24,
    width: 176,
    maxWidth: '100%',
    borderRadius: 8,
    backgroundColor: '$surfaceMuted',
});

/** A link, or a button where there is no address, that goes where the card goes. Native has no address. */
export interface ResumeNavigation {
    readonly href: string | undefined;
    readonly onPress: () => void;
}

/**
 * @componentKind render
 */
export const ResumeCardFrame: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <Frame level="md">{children}</Frame>
);

/**
 * Where the more-actions menu stands: over the photo's end corner.
 *
 * @componentKind render
 */
export const ResumeCardMenuSlot: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack position="absolute" top={14} right={14} zIndex={1}>
        {children}
    </YStack>
);

/**
 * The photo's rounded box, hidden from a screen reader: the name says what it is.
 *
 * @componentKind render
 */
export const ResumeCardPhoto: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack borderRadius={14} overflow="hidden" aria-hidden>
        {children}
    </YStack>
);

/**
 * The photo of a recipe that can be opened: a press on it opens it too.
 *
 * @componentKind render
 */
export const ResumeCardPressablePhoto: FC<{ readonly children: ReactNode; readonly onPress: () => void }> = ({
    children,
    onPress,
}) => (
    <ResumeCardPhoto>
        <PressScale onPress={onPress}>{children}</PressScale>
    </ResumeCardPhoto>
);

/**
 * The photo of a card that cannot name its recipe.
 *
 * @componentKind render
 */
export const ResumeCardNoPhoto: FC = () => (
    <YStack height={128} alignItems="center" justifyContent="center" backgroundColor="$surfaceMuted">
        <Icon name="image" size={48} />
    </YStack>
);

/**
 * The card's name and step; the name goes to the recipe.
 *
 * @componentKind render
 */
export const ResumeCardName: FC<ResumeNavigation & { readonly name: string; readonly step: string }> = ({
    name,
    step,
    onPress,
}) => (
    <Block>
        <PressScale accessibilityRole="link" accessibilityLabel={name} onPress={onPress}>
            <Name typeRole="sectionTitle">{name}</Name>
        </PressScale>
        <Text typeRole="meta" color="$inkMuted">
            {step}
        </Text>
    </Block>
);

/**
 * The name's place while the recipe is read.
 *
 * @componentKind render
 */
export const ResumeCardPendingName: FC<ResumeNavigation & { readonly label: string; readonly step: string }> = ({
    label,
    step,
    onPress,
}) => (
    <Block>
        <PressScale accessibilityRole="link" accessibilityLabel={label} width="fill" onPress={onPress}>
            <Bone />
        </PressScale>
        <Text typeRole="meta" color="$inkMuted">
            {step}
        </Text>
    </Block>
);

/**
 * The name and reason of a card whose recipe is gone.
 *
 * @componentKind render
 */
export const ResumeCardGone: FC<{ readonly name: string; readonly line: string }> = ({ name, line }) => (
    <Block>
        <Name typeRole="sectionTitle" role="heading">
            {name}
        </Name>
        <Text typeRole="meta" color="$inkMuted">
            {line}
        </Text>
    </Block>
);

/**
 * The timer that matters now: its time, its name, how many there are and the line that empties.
 *
 * @componentKind render
 */
export const ResumeCardTimer: FC<{ readonly timer: ResumeTimerView }> = ({ timer }) => (
    <YStack marginHorizontal={10} marginTop={16} accessible accessibilityLabel={timer.spoken}>
        <XStack flexWrap="wrap" alignItems="baseline" columnGap={14}>
            <Text typeRole="figureLarge" color={timer.paused ? '$inkMuted' : '$ink'}>
                {timer.time}
            </Text>
            <Name typeRole="sectionTitle" flexGrow={1} flexShrink={1}>
                {timer.name}
                {timer.note === undefined ? null : (
                    <Text typeRole="body" color="$inkMuted">
                        {` ${timer.note}`}
                    </Text>
                )}
            </Name>
            {timer.count === undefined ? null : (
                <Text typeRole="caption" color="$inkMuted" marginLeft="auto">
                    {timer.count}
                </Text>
            )}
        </XStack>
        <YStack marginTop={8}>
            <TimerLine fraction={timer.fraction} fill={timer.fill} />
        </YStack>
    </YStack>
);

/**
 * The card's action row, held at its foot.
 *
 * @componentKind render
 */
export const ResumeCardFooter: FC<{ readonly children: ReactNode }> = ({ children }) => (
    <YStack marginHorizontal={10} marginTop="auto" paddingTop={16} alignItems="stretch">
        {children}
    </YStack>
);

/**
 * "Continue cooking", or "Continue" where that does not fit the card.
 *
 * @componentKind render
 */
export const ResumeContinue: FC<
    ResumeNavigation & { readonly accessibilityLabel: string; readonly full: string; readonly short: string }
> = ({ accessibilityLabel, full, short, onPress }) => {
    const label = nativeButtonLabel([full, short], (useCardWidth() ?? 0) - BESIDE_BUTTON, useTextScale(), {
        icon: true,
        outlined: false,
    });

    return (
        <Button
            icon="chevronRight"
            iconPlacement="end"
            width="fill"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
        >
            {label}
        </Button>
    );
};

/** The one button of an unavailable card. */
export interface ResumeEndProps {
    readonly full: string;
    readonly short: string;
    /** Only where `short` does not fit (D214). */
    readonly lastShort: string;
    /** What a screen reader hears while a short form shows. It holds its words (WCAG 2.5.3). */
    readonly shortSpoken: string;
    readonly focusRequested: boolean;
    readonly onFocusRequestHandled?: () => void;
    readonly onPress: () => void;
}

/**
 * "End this session", or "End session" where that does not fit the card (D213).
 *
 * @componentKind render
 */
export const ResumeEnd: FC<ResumeEndProps> = ({ full, short, lastShort, shortSpoken, ...button }) => {
    const label = nativeButtonLabel([full, short, lastShort], (useCardWidth() ?? 0) - BESIDE_BUTTON, useTextScale(), {
        icon: false,
        outlined: true,
    });

    return (
        <Button variant="secondary" accessibilityLabel={label === full ? full : shortSpoken} {...button}>
            {label}
        </Button>
    );
};
