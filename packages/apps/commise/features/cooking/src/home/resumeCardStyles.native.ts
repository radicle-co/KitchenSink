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
