/**
 * @module @commise/features-recipes — native discovery FRAME (T076 / US2; slice 5 of the UI overhaul).
 *
 * The React Native twin of `RecipeDiscoveryFrame`: the same chrome, pinned above the discovery suspense boundary that
 * arrives as `children`, so a pending or failed search never unmounts the field a viewer is typing in
 * (`docs/design/uiOverhaul/buildSpec.md` §3.3, §4.4, §4.5). The filters arrive in the ONE presentation the container
 * decided — a 256 pt panel beside the results on a tablet held wide, otherwise a Filters button with the sort, the
 * applied-filter chips and the sheet — and the count line is one visible element that is also the polite live region,
 * mounted empty with the frame so it outlives every body the boundary swaps in. Colour is read from the theme at render (D15).
 *
 * Back-to-browse lives HERE, rather than in the result grid's scrolling header, where it existed only while results
 * rendered: a "see all" whose list was still loading or had failed would have left no way back to the rails. It shows only
 * after a "see all", so it costs the pinned area one 44pt row only in the state that needs it.
 *
 * Like its web twin it owns one piece of local UI state — `searchFocused` — gating the recent-search panel (U7) to the
 * idle state. The heading takes the screen-reader cursor when `headingFocusSignal` advances.
 *
 * ## Compact height (`docs/design/compactHeightLayout.md` §5.4)
 *
 * Sideways, the stacked chrome left the results 16 to 76 dp, and about 0 with the keyboard open. In compact height
 * (`useCompactHeight`) the heading shares a wrapping row with the field, and the filter trigger, back to browse and the
 * sort share one wrapping row, in the same reading order. While compact AND a keyboard is open (`useFrameCollapsed`)
 * AND the frame's own field has focus, that controls row steps aside; a keyboard raised by the filter sheet's search
 * leaves it alone, because the row holds the trigger and the sheet it keeps open. ⛔ Two groups hold the chrome in EVERY
 * layout, the field the header group's last child, so the field never changes parent or index: a remounted field would
 * lose focus and its keyboard. The recent-search rows scroll in every layout, and the first tap with the keyboard up lands
 * on a query. A compact window is never wide enough for the panel (`filterPresentationOf`), so the sheet presentation is
 * the only one it sees. *
 * ## Switching between the sheet and the panel
 *
 * The same rule holds across the panel: both presentations are ONE tree, so turning a tablet across the breakpoint keeps
 * the field (focused, keyboard up), the count line and the whole results body mounted. Only the title moves, above the
 * panel row. `RecipeDiscoveryFrame.native.test.tsx` ("switching between the sheet and the panel") holds it.
 *
 * @pattern Policy — `useCompactHeight` chooses the title: the heading shares the field's row in compact height
 */
import { useLocale, useMessages } from '@commise/i18n/react';
import { useCompactHeight, useFrameCollapsed } from '@commise/ui/layout';
import { LiveRegion } from '@commise/ui/live-region';
import { nativeTokens } from '@commise/ui/native';
import { SearchField } from '@commise/ui/search-field';
import { useTheme } from '@commise/ui/theme';
import { useState } from 'react';
import type { FC } from 'react';
import { StyleSheet, View } from 'react-native';

import { DiscoveryControls } from './DiscoveryControls.native.js';
import { DiscoveryHeaderGroup } from './DiscoveryHeaderGroup.native.js';
import { DiscoveryRecentSearches } from './DiscoveryRecentSearches.native.js';
import { DiscoverySortMenu } from './DiscoverySortMenu.native.js';
import { DiscoveryTitle } from './DiscoveryTitle.native.js';
import { discoveryMessages } from './messages.js';
import { DISCOVER_SEARCH_ID, formatDiscoveryResultsSummary, type RecipeDiscoveryFrameProps } from './model.js';

/**
 * @componentKind orchestration
 */
export const RecipeDiscoveryFrame: FC<RecipeDiscoveryFrameProps> = ({
    searchValue,
    onSearchChange,
    searching,
    headingFocusSignal,
    resultsSummary,
    recentSearches,
    filters,
    sort,
    onExitToBrowse,
    children,
}) => {
    const discovery = useMessages(discoveryMessages);
    const locale = useLocale();
    const { colors } = useTheme();

    // Local UI state ONLY: whether the keyword field holds focus. The recent searches appear on focus and vanish on
    // blur, so they never sit permanently between the field and the results.
    const [searchFocused, setSearchFocused] = useState(false);
    const compact = useCompactHeight();
    // ⛔ The keyboard must be the FIELD's: the filter sheet's own ingredient search raises one too, and stepping the
    // controls aside then would unmount the trigger and the sheet it holds open, a change of context on focus
    // (SC 3.2.1). A collapse never unmounts a slot that holds state or a modal.
    const collapsed = useFrameCollapsed() && searchFocused;
    const sheet = filters?.presentation === 'sheet' ? filters : undefined;
    const panel = filters?.presentation === 'panel' ? filters : undefined;
    const sortControl = sort === undefined ? null : <DiscoverySortMenu active={sort.active} onChange={sort.onChange} />;

    const search = (
        <SearchField
            id={DISCOVER_SEARCH_ID}
            label={discovery.searchLabel}
            labelVisibility="hidden"
            clearLabel={discovery.clearSearch}
            placeholder={discovery.searchPlaceholder}
            value={searchValue}
            onChangeText={onSearchChange}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
        />
    );

    // Mounted empty and never unmounted by a body swap: this is the live region. When nothing was found the no-result
    // heading below already shows the same sentence, so the line keeps ANNOUNCING it but stops showing it.
    const summary =
        resultsSummary === undefined ? '' : formatDiscoveryResultsSummary(resultsSummary, discovery, locale);
    const count =
        resultsSummary?.count === 0 ? (
            <LiveRegion politeness="polite" visuallyHidden>
                {summary}
            </LiveRegion>
        ) : (
            <LiveRegion politeness="polite" style={[styles.count, { color: colors.inkMuted }]}>
                {summary}
            </LiveRegion>
        );

    const rest = (
        <>
            <DiscoveryRecentSearches
                recentSearches={recentSearches}
                fieldFocused={searchFocused}
                searching={searching}
            />
            <DiscoveryControls
                compact={compact}
                collapsed={collapsed}
                sheet={sheet}
                sort={sortControl}
                onExitToBrowse={onExitToBrowse}
            />
            <View style={styles.countRow}>
                {count}
                {panel === undefined ? null : sortControl}
            </View>
            {children}
            {sheet?.sheet}
        </>
    );

    // ONE tree for both presentations, with a fixed slot for each part: the presentation follows the window's width, so
    // turning a tablet switches it. A part that moved to another parent would be a new element each time (the field's
    // focus and keyboard gone, the results remounted, the live region remounted with its text inside), so only the
    // slots' contents and the styles change. With the panel the title sits above the panel row, and the header group
    // keeps the field alone.
    return (
        <View style={[styles.container, compact && styles.containerCompact]}>
            {panel === undefined || compact ? null : <DiscoveryTitle focusSignal={headingFocusSignal} />}
            <View style={panel === undefined ? styles.fill : styles.panelRow}>
                {panel?.panel}
                <View style={panel === undefined ? styles.fill : styles.resultsColumn}>
                    <DiscoveryHeaderGroup
                        compact={compact}
                        headingFocusSignal={headingFocusSignal}
                        search={search}
                        drawsHeading={panel === undefined}
                    />
                    {/* Without the panel the large title is in the header group above and insets its own sides, so
                        everything under it pads itself here; with the panel the row that holds the panel and this column
                        pads instead. */}
                    <View style={panel === undefined ? styles.rest : styles.restInPanel}>{rest}</View>
                </View>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        gap: nativeTokens.spacing[4],
        paddingTop: nativeTokens.spacing[2],
    },
    rest: { flex: 1, gap: nativeTokens.spacing[4], paddingHorizontal: nativeTokens.spacing[4] },
    restInPanel: { flex: 1, gap: nativeTokens.spacing[4] },
    containerCompact: { gap: nativeTokens.spacing[2] },
    fill: { flex: 1, gap: nativeTokens.spacing[4] },
    resultsColumn: { flex: 1, minWidth: 0, gap: nativeTokens.spacing[4] },
    panelRow: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: nativeTokens.spacing[6],
        paddingHorizontal: nativeTokens.spacing[4],
    },
    countRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: nativeTokens.spacing[3],
    },
    // `flexShrink`: the line sits in a row, where a long query would otherwise run past the screen's edge, not wrap.
    count: { ...nativeTokens.type.meta, flexShrink: 1, fontVariant: ['tabular-nums', 'lining-nums'] },
});
