import { Elevated } from '@commise/ui/elevation';
import { Text } from '@commise/ui/text';
import { nativeTokens } from '@commise/ui/native';
import { styled, YStack } from 'tamagui';

/** What stands beside the button in the card's width: the card's border and padding and the footer's margins. */
export const BESIDE_BUTTON = 2 * (1 + 6 + 10);

export const Frame = styled(Elevated, {
    name: 'ResumeCardFrame',
    flexGrow: 1,
    backgroundColor: '$paper',
    borderRadius: '$lg',
    borderWidth: 1,
    borderColor: '$lineDivider',
    padding: 6,
    paddingBottom: 16,
});

export const Name = styled(Text, { name: 'ResumeCardName', fontFamily: nativeTokens.fontFace.display.semibold });

export const Block = styled(YStack, { name: 'ResumeCardBlock', marginHorizontal: 10, marginTop: 12 });

export const Bone = styled(YStack, {
    name: 'ResumeCardBone',
    height: 24,
    width: 176,
    maxWidth: '100%',
    borderRadius: '$sm',
    backgroundColor: '$surfaceMuted',
});

/** A link, or a button where there is no address, that goes where the card goes. Native has no address. */
export interface ResumeNavigation {
    readonly href: string | undefined;
    readonly onPress: () => void;
}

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
