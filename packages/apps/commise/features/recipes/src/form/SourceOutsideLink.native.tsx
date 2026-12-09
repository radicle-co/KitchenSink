/**
 * @module @commise/features-recipes/form — `SourceOutsideLink` (native): a link-role press target that opens an address in the
 * browser, for the Source row's site and help link. Styled with Tamagui only (ADR-0080).
 *
 * @pattern Adapter over `PressScale` — a link-role press target that opens an address in the browser
 */
import { touchFloor } from '@commise/ui/layout';
import { PressScale } from '@commise/ui/press-scale';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';
import { styled, YStack } from 'tamagui';

// The site is often a short string, and a link that small is unhittable under the touch floor.
const LinkTouch = styled(YStack, { name: 'SourceLinkTouch', justifyContent: 'center', minHeight: touchFloor() });

// `actionText` is 6.20:1 on the light page and 9.61:1 on the dark one. Underlined so the affordance does not ride on colour alone.
const LinkText = styled(Text, {
    name: 'SourceLinkText',
    typeRole: 'caption',
    color: '$actionText',
    textDecorationLine: 'underline',
});

/** Props for `SourceOutsideLink`. */
export interface SourceOutsideLinkProps {
    readonly text: string;
    /** The cook pressed the link. */
    readonly onPress: () => void;
}

/**
 * A link that opens in the browser.
 *
 * @componentKind orchestration
 */
export const SourceOutsideLink: FC<SourceOutsideLinkProps> = ({ text, onPress }) => (
    <PressScale accessibilityRole="link" accessibilityLabel={text} onPress={onPress}>
        <LinkTouch>
            <LinkText>{text}</LinkText>
        </LinkTouch>
    </PressScale>
);
