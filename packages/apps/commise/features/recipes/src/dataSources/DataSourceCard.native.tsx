/**
 * @module @commise/features-recipes/dataSources — native Data sources CARD (render; plan R55, design §S16).
 *
 * The React Native twin of `DataSourceCard.tsx`: the same model, the same order and the same rule for a term beside or
 * above its value (`sourceCardLayoutOf`), read from the window. React Native has no declarative link, so opening one is
 * a platform call, injected as `onOpen` and defaulting to `openExternalUrl`, the house adapter every link that leaves
 * the app goes through.
 *
 * ⛔ The credit renders word for word, in a `Text` of its own that carries its language (`accessibilityLanguage`), so
 * VoiceOver reads it in that language. Android has no equivalent and reads it in the app's language; that gap is
 * recorded, not papered over with a translation.
 */
import { useMessages } from '@commise/i18n/react';
import { contentWidthOf } from '@commise/ui/container-class';
import { Elevated } from '@commise/ui/elevation';
import { cappedFontScale } from '@commise/ui/font-scale-cap';
import { PressScale } from '@commise/ui/press-scale';
import { Text } from '@commise/ui/text';
import { ToneScope } from '@commise/ui/tone-scope';
import type { FC, ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { styled, View } from 'tamagui';

import { openExternalUrl } from '../detail/openExternalUrl.native.js';
import { dataSourcesMessages } from './messages.js';
import {
    dataSourceCardModel,
    sourceCardLayoutOf,
    type DataSourceCardNativeProps,
    type DataSourceLink,
    type SourceCardLayout,
} from './model.js';

/** The term column, at text scale 1, of each layout that has one. */
const TERM_WIDTH: Readonly<Record<SourceCardLayout, number | undefined>> = {
    stacked: undefined,
    beside: 64,
    roomy: 80,
};

// `Elevated` is the view that has the fill, or Android draws no shadow.
const CardFrame = styled(Elevated, {
    name: 'DataSourceCard',
    level: 'md',
    backgroundColor: '$paperRaised',
    borderRadius: '$xl',
    borderWidth: 1,
    borderColor: '$raisedEdge',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: '$2',

    variants: {
        layout: {
            stacked: {},
            beside: {},
            roomy: { paddingHorizontal: 28, paddingTop: '$5', paddingBottom: '$3' },
        } satisfies Record<SourceCardLayout, object>,
    } as const,
});

const Row = styled(View, {
    name: 'DataSourceRow',

    variants: {
        layout: {
            stacked: { flexDirection: 'column' },
            beside: { flexDirection: 'row', columnGap: '$3' },
            roomy: { flexDirection: 'row', columnGap: '$3' },
        } satisfies Record<SourceCardLayout, object>,
        divided: { true: { borderTopWidth: 1, borderTopColor: '$lineDivider' } },
        // The credit's tinted fill reaches past the text and gives the reach back as padding.
        tinted: { true: { backgroundColor: '$accentTint', borderRadius: '$md' } },
    } as const,
});

// The value takes what the term leaves, and wraps inside it.
const ValueColumn = styled(View, { name: 'DataSourceValue', flexGrow: 1, flexShrink: 1, minWidth: 0 });

/** A link's touch box, and the box of a licence that is not a link: one line of `label` in 48. */
const TouchBox = styled(View, {
    name: 'DataSourceTouchBox',
    minHeight: 48,
    paddingVertical: 14,
});

/**
 * A link that leaves the app: its words underlined, its arrow silent and bound to the last word.
 *
 * @componentKind render
 */
const ExternalLink: FC<{
    readonly link: DataSourceLink;
    readonly onOpen: (href: string) => void;
    readonly children: string;
}> = ({ link, onOpen, children }) => (
    <PressScale
        accessibilityRole="link"
        accessibilityLabel={link.accessibleName}
        onPress={() => {
            onOpen(link.href);
        }}
    >
        <TouchBox>
            {/* A `Text` starts as `body` in `ink`, also inside another one, so each names its role and colour. */}
            <Text typeRole="label" color="$actionText">
                <Text typeRole="label" color="$actionText" textDecorationLine="underline">
                    {children}
                </Text>
                <Text typeRole="label" color="$actionText" aria-hidden>
                    {'\u00a0↗'}
                </Text>
            </Text>
        </TouchBox>
    </PressScale>
);

/**
 * A term, in a column of the given width, or as wide as the row when there is none.
 *
 * @componentKind render
 */
const TermColumn: FC<{
    readonly width: number | undefined;
    readonly paddingTop?: number;
    readonly children: ReactNode;
}> = ({ width, paddingTop, children }) => (
    <View width={width} paddingTop={paddingTop}>
        <Text typeRole="meta" color="$inkMuted">
            {children}
        </Text>
    </View>
);

/**
 * One cited source (native): its heading, names, edition, licence, credit, conversion note and website.
 *
 * @param props - The source, and the adapter that opens a verified link.
 * @returns The card.
 * @componentKind render
 */
export const DataSourceCard: FC<DataSourceCardNativeProps> = ({ source, onOpen = openExternalUrl }) => {
    const messages = useMessages(dataSourcesMessages);
    const card = dataSourceCardModel(source, messages);
    const { width, fontScale } = useWindowDimensions();
    const scale = cappedFontScale(fontScale);
    const layout = sourceCardLayoutOf(contentWidthOf(width), scale);
    const column = TERM_WIDTH[layout];
    const termWidth = column === undefined ? undefined : column * scale;
    // How far the credit's fill reaches past the text on each side.
    const reach = layout === 'roomy' ? 12 : 8;

    return (
        <ToneScope tone="paperRaised">
            <CardFrame layout={layout}>
                <Text typeRole="sectionTitle" role="heading" aria-level={2}>
                    {source.publisher}
                </Text>
                <Text typeRole="body" marginTop="$1">
                    {source.name}
                </Text>
                <View marginTop="$4">
                    <Row layout={layout} divided paddingVertical="$3">
                        <TermColumn width={termWidth}>{messages.editionLabel}</TermColumn>
                        <ValueColumn>
                            <Text typeRole="meta">{source.edition}</Text>
                        </ValueColumn>
                    </Row>
                    {/* No padding of its own: the link brings the height, and the term gets the top of it. */}
                    <Row layout={layout} divided>
                        <TermColumn width={termWidth} paddingTop={14}>
                            {messages.licenceLabel}
                        </TermColumn>
                        {/* Stacked, the value moves up by the link's padding, to stand directly under the term. */}
                        <ValueColumn marginTop={layout === 'stacked' ? -14 : undefined}>
                            {card.licence === null ? (
                                <TouchBox>
                                    <Text typeRole="meta">{source.licenceName}</Text>
                                </TouchBox>
                            ) : (
                                <ExternalLink link={card.licence} onOpen={onOpen}>
                                    {source.licenceName}
                                </ExternalLink>
                            )}
                        </ValueColumn>
                    </Row>
                    <Row
                        layout={layout}
                        tinted
                        paddingVertical="$3"
                        marginHorizontal={-reach}
                        paddingHorizontal={reach}
                    >
                        <TermColumn width={termWidth}>{messages.creditLabel}</TermColumn>
                        <ValueColumn>
                            {/* Its own `Text`, so it can carry its language: VoiceOver reads it in that language
                                (WCAG 2.2 SC 3.1.2). `accessibilityLanguage` is iOS-only. */}
                            <Text typeRole="meta" accessibilityLanguage={source.attributionLanguage}>
                                {source.attribution}
                            </Text>
                        </ValueColumn>
                    </Row>
                </View>
                {source.converted ? (
                    <Text typeRole="meta" color="$inkMuted" marginTop="$3">
                        {messages.convertedNote}
                    </Text>
                ) : null}
                {card.homepage !== null && (
                    <View marginTop="$1">
                        <ExternalLink link={card.homepage} onOpen={onOpen}>
                            {messages.homepageLink}
                        </ExternalLink>
                    </View>
                )}
            </CardFrame>
        </ToneScope>
    );
};
