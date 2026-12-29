/**
 * @module @commise/features-recipes/dataSources — native Data sources LOADING state (render; design §S16).
 *
 * The React Native twin of `DataSourcesSkeleton.tsx`: the caption, shown and spoken politely through `LiveRegion`
 * (React Native has no live region of its own on iOS), and three inert placeholder cards kept out of the accessibility
 * tree. Inert, not pulsing, as the native list skeletons are, so no reduced-motion gate is needed.
 */
import { useMessages } from '@commise/i18n/react';
import { LiveRegion } from '@commise/ui/live-region';
import type { FC } from 'react';
import { styled, View, YStack } from 'tamagui';

import { dataSourcesMessages } from './messages.js';

/** How many placeholder cards stand in for the list. */
const PLACEHOLDER_CARDS = [0, 1, 2] as const;

const Column = styled(YStack, { name: 'DataSourcesPlaceholders', gap: '$3' });

// About as tall as a source card on a phone, so the sheet does not jump when the list lands.
const Placeholder = styled(View, {
    name: 'DataSourcePlaceholder',
    height: 410,
    borderRadius: '$xl',
    backgroundColor: '$surfaceMuted',
});

/**
 * The read's pending state (native): the caption, spoken politely, and three inert placeholder cards.
 *
 * @returns The loading state.
 * @componentKind render
 */
export const DataSourcesSkeleton: FC = () => {
    const messages = useMessages(dataSourcesMessages);

    return (
        <Column>
            <LiveRegion politeness="polite" typeRole="meta" tone="inkMuted">
                {messages.loading}
            </LiveRegion>
            <Column aria-hidden>
                {PLACEHOLDER_CARDS.map((card) => (
                    <Placeholder key={card} />
                ))}
            </Column>
        </Column>
    );
};
