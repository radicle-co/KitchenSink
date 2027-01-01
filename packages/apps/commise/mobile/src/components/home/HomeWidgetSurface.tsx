/**
 * @module home/HomeWidgetSurface — the post-login Home widget-surface host (mobile; US-000 / FR-046).
 *
 * The composition root of the three-layer Home surface, mirroring the web host:
 *  - **discovery** — features register their widget descriptors into the ditox {@link homeContainer};
 *    resolved here via `resolveHomeWidgets`.
 *  - **composition** — `curateHomeWidgets` gates the resolved descriptors by live **capability** and the
 *    viewer's subscription **tier**. In Home v1 the recipe widget is the only **live** widget; the unshipped
 *    005–009 cohort is present as **skeleton placeholders** (CR-001) that gate themselves out the moment the
 *    backing service ships and the feature's live widget (same id) takes over.
 *  - **render** — each curated descriptor is drawn through a slot wrapped in a per-widget `ErrorBoundary`:
 *    a live widget with a **bespoke** slot (the recipe widget, which needs its data + nav) through
 *    `renderers`; a **placeholder** through the generic {@link RoadmapWidgetSlot} loader seam. A live id with
 *    no bespoke renderer is **skipped** (graceful version skew).
 *
 * The host also renders Home's large title (the greeting, which carries no avatar) as the scroller's first
 * child, takes the scroller's `bind` from the screen's `ScrollHost`, and threads the navigation intents down to the
 * recipe slot. The tab bar and the floating create button are NOT here: the navigator owns the
 * bar and `HomeScreen` floats the other two over this scroller. `container` and `renderers` are injectable seams.
 */
import { profileEntryOf, resolveErrorReporter, type HomeWidgetId } from '@commise/features-core';
import {
    HomeNudgeContext,
    useHomeWidgets,
    useOncePerSessionNudge,
    type HomeWidgetSlot,
} from '@commise/features-core/home';
import { RESUME_COOKING_WIDGET_ID } from '@commise/features-cooking/home';
import { RECIPE_HOME_WIDGET_ID } from '@commise/features-recipes';
import { LIVE_CAPABILITIES } from '@commise/features-recipes/widget';
import { homeMessages } from '@commise/features-core/home';
import { useMessages } from '@commise/i18n/react';
import { paidFeatureStateOf } from '@commise/features-account';
import { useFabReservedBottom } from '@commise/ui/create-fab';
import { nativeTokens } from '@commise/ui/native';
import { Text } from '@commise/ui/text';
import type { ScrollBind } from '@commise/ui/scroll-host';
import type { Container } from 'ditox';
import { Suspense, useMemo, useState, type ComponentType, type JSX, type ReactNode } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useUserProfile } from '../../hooks/useUserProfile.js';
import type { PageMeasure } from './HomeCreateButton.js';
import { HomeGreeting } from './HomeGreeting.js';
import { HomeWidgetErrorNotice } from './HomeWidgetErrorNotice.js';
import { homeContainer } from './homeContainer.js';
import { RecipeWidgetHost, RecipeWidgetPropsContext } from './RecipeWidgetHost.js';
import type { RecipeWidgetSlotProps } from './RecipeWidgetSlot.js';
import { ResumeCookingHost } from './ResumeCookingHost.js';
import { ResumeCookingRoutesContext, type ResumeCookingRoutes } from './resumeCookingRoutes.js';
import { RoadmapWidgetSlot } from './RoadmapWidgetSlot.js';
import { SubscriptionNudge } from './SubscriptionNudge.js';

/** The render map of the live widgets. Module-level, so each component has one identity. */
const RENDERERS: Readonly<Record<HomeWidgetId, ComponentType>> = {
    [RECIPE_HOME_WIDGET_ID]: RecipeWidgetHost,
    [RESUME_COOKING_WIDGET_ID]: ResumeCookingHost,
};

/** Props for {@link HomeWidgetSurface}. `container`/`renderers` are injectable seams for tests. */
export interface HomeWidgetSurfaceProps {
    /** Invoked when the recipe widget's "see all recipes" entry (or the Recipes tab) is activated. */
    readonly onSeeAllRecipes: () => void;
    /** Invoked with the activated recipe's id when a "Recent recipes" card is tapped. */
    readonly onSelectRecipe: (id: string) => void;
    /** "Continue cooking" on an open dish's card. */
    readonly onContinueCooking: (recipeId: string) => void;
    /** The bind for this screen's one vertical scroller, from its `ScrollHost` (`TabRootScreen`). */
    readonly scrollBind?: ScrollBind;
    /** What the scroller reports of its own size and its content's. */
    readonly pageMeasure?: PageMeasure;
    /** The recent block's first run: open an empty editor (`buildSpec.md` §4.2). With Discover, its ways in show. */
    readonly onCreateRecipe?: () => void;
    /** The first run: paste an ingredient list. */
    readonly onPasteIngredients?: () => void;
    /** The first run: go to Discover. */
    readonly onFindOnDiscover?: () => void;
    /** The appShell container to resolve widget descriptors from. Defaults to the app singleton. */
    readonly container?: Container;
    /** Map of widget id → the bespoke slot component that renders it. Defaults to the v1 renderer set. */
    readonly renderers?: Readonly<Record<HomeWidgetId, ComponentType>>;
}

/**
 * The Home widget surface (mobile).
 *
 * @param props - The navigation intents plus optional injectable `container` / `renderers` seams.
 * @returns The chrome, the greeting, the capability/tier-gated widget list, and the once-per-session nudge.
 */
export function HomeWidgetSurface({
    onSeeAllRecipes,
    onSelectRecipe,
    onContinueCooking,
    scrollBind,
    pageMeasure,
    onCreateRecipe,
    onPasteIngredients,
    onFindOnDiscover,
    container = homeContainer,
    renderers,
}: HomeWidgetSurfaceProps): JSX.Element {
    const home = useMessages(homeMessages);
    const fabRoom = useFabReservedBottom();
    const profile = useUserProfile();

    // Plan 2026-10-14-009 D13: the viewer's paid features alone decide the widget tier and whether the upsell nudge is
    // offered (owner ruling 2026-10-13). While the profile loads, or if it failed, neither is.
    const paidFeatures = paidFeatureStateOf(profile);
    const nudge = useOncePerSessionNudge(paidFeatures === 'upsell');
    const cookName = profileEntryOf(profile).name;

    // B23/DA9 — a widget render throw must never be silent. Resolved from the injected `errorReporterToken`
    // (never a hard-coded Sentry import), mirroring the web host so both platforms share ONE reporting seam.
    const reportWidgetError = resolveErrorReporter(container);

    // The recipe slot needs the navigation intents and, because its OWN inner boundary catches a throw before the
    // per-widget boundary below ever sees it, the reporting seam too (B23/DA9). They travel by context to a
    // module-level host (`RENDERERS`): a component type built here from those values would remount the slot
    // whenever one of them changed identity.
    const recipeSlotProps = useMemo<RecipeWidgetSlotProps>(
        () => ({
            onSeeAllRecipes,
            onSelectRecipe,
            ...(onCreateRecipe === undefined ? {} : { onCreateRecipe }),
            ...(onPasteIngredients === undefined ? {} : { onPasteIngredients }),
            ...(onFindOnDiscover === undefined ? {} : { onFindOnDiscover }),
            onWidgetError: (error) => reportWidgetError(error, { widget: RECIPE_HOME_WIDGET_ID }),
        }),
        [onSeeAllRecipes, onSelectRecipe, onCreateRecipe, onPasteIngredients, onFindOnDiscover, reportWidgetError],
    );

    const [greetingFocus, setGreetingFocus] = useState(0);
    const cookingRoutes = useMemo<ResumeCookingRoutes>(
        () => ({
            onOpenRecipe: onSelectRecipe,
            onContinue: onContinueCooking,
            // D7's fallback only: the next widget's heading is inside its package.
            focusAfterSection: () => {
                setGreetingFocus((last) => last + 1);
            },
        }),
        [onSelectRecipe, onContinueCooking],
    );

    const activeRenderers = renderers ?? RENDERERS;

    const curated = useHomeWidgets({
        container,
        renderers: activeRenderers,
        liveCapabilities: LIVE_CAPABILITIES,
        paidFeatures,
    });

    /**
     * One widget: a live one through its bespoke slot, a placeholder through its loader seam. Which of the two (and
     * whether a live id can be drawn at all) is `useHomeWidgets`' decision, shared with web; the boundary is ours.
     *
     * @param slot - The curated slot.
     * @returns Its boundary-wrapped render.
     */
    const renderWidget = (slot: HomeWidgetSlot): ReactNode => {
        const { descriptor } = slot;

        // A live widget with a bespoke slot. Its last-resort fallback is the localized
        // `HomeWidgetErrorNotice`, matching web: a `null` here meant a slot-level throw
        // (not just a widget-body one — the recipe slot's own inner boundary handles that)
        // erased the whole slot into unexplained blank space, with nothing announced to
        // assistive tech. Losing the content is acceptable; saying nothing about it is not.
        //
        // It sits in a `Suspense` too, as on web: the widget-surface contract is a per-widget ErrorBoundary +
        // Suspense, and a bespoke renderer may be `React.lazy`. Without the boundary one widget still resolving
        // suspended the whole surface, greeting and siblings included.
        if (slot.kind === 'bespoke') {
            const { Widget } = slot;

            return (
                <ErrorBoundary
                    key={descriptor.id}
                    fallback={<HomeWidgetErrorNotice />}
                    onError={(error) => reportWidgetError(error, { widget: descriptor.id })}
                >
                    <Suspense fallback={null}>
                        <Widget />
                    </Suspense>
                </ErrorBoundary>
            );
        }

        // A roadmap PLACEHOLDER keeps a `null` fallback — also matching web, and deliberately
        // NOT the notice above. A skeleton is itself a stand-in for a feature that has not
        // shipped, so there is no content whose loss is worth announcing; a notice would report
        // the failure of something the viewer was never promised. The throw is still reported.
        return (
            <ErrorBoundary
                key={descriptor.id}
                fallback={null}
                onError={(error) => reportWidgetError(error, { widget: descriptor.id })}
            >
                <RoadmapWidgetSlot descriptor={descriptor} />
            </ErrorBoundary>
        );
    };

    return (
        <View style={styles.screen}>
            <HomeNudgeContext.Provider value={{ trigger: nudge.trigger }}>
                <RecipeWidgetPropsContext.Provider value={recipeSlotProps}>
                    <ResumeCookingRoutesContext value={cookingRoutes}>
                        <ScrollView
                            keyboardShouldPersistTaps="handled"
                            {...scrollBind}
                            {...pageMeasure}
                            accessibilityLabel={home.regionLabel}
                            style={styles.region}
                            contentContainerStyle={[styles.regionContent, { paddingBottom: fabRoom }]}
                        >
                            {/* The one-row header is the scroller's first child; it sits on the app canvas, never in a card (§1.6). */}
                            <HomeGreeting
                                focusSignal={greetingFocus}
                                {...(cookName === undefined ? {} : { name: cookName })}
                            />

                            {/* The widgets pad themselves: the header insets its own sides, so the region does not pad. */}
                            <View style={styles.widgets}>
                                {curated.live.map(renderWidget)}

                                {/* The placeholders sit together, AFTER the recent recipes, under one "Coming soon" heading (owner
                        ruling; `buildSpec.md` §4.2). Gone with the last placeholder. */}
                                {curated.comingSoon.length > 0 && (
                                    <View style={styles.comingSoon}>
                                        {/* The heading and its line are one group, 4 pt apart, as on web (`gap-1`). */}
                                        <View style={styles.comingSoonHeader}>
                                            <Text role="heading" typeRole="sectionTitle" color="$ink">
                                                {home.roadmap.comingSoonHeading}
                                            </Text>
                                            <Text typeRole="body" color="$inkMuted">
                                                {home.roadmap.comingSoonBody}
                                            </Text>
                                        </View>
                                        {curated.comingSoon.map(renderWidget)}
                                    </View>
                                )}
                            </View>
                        </ScrollView>
                    </ResumeCookingRoutesContext>
                </RecipeWidgetPropsContext.Provider>
            </HomeNudgeContext.Provider>

            <SubscriptionNudge open={nudge.visible} onDismiss={nudge.dismiss} />
        </View>
    );
}

const styles = StyleSheet.create({
    // Transparent so the root `AppCanvas` beach-glow gradient shows through (issue #145). An opaque
    // fill here occludes the whole canvas and restores the flat page the wireframes never had.
    screen: { flex: 1, backgroundColor: 'transparent' },
    region: { flex: 1 },
    // The foot clears the floating create button, which floats over it: its height, its margin and 16 (§3.4).
    regionContent: { paddingTop: 8, gap: 16 },
    widgets: { paddingHorizontal: 16, gap: 16 },
    comingSoon: { gap: nativeTokens.spacing[4] },
    comingSoonHeader: { gap: nativeTokens.spacing[1] },
});
