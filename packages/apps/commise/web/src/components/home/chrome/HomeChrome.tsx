'use client';

/**
 * @module home/chrome/HomeChrome — the web app shell's layout (`docs/design/uiOverhaul/buildSpec.md` §3.2): the
 * {@link HomeSidebar} at `nav` (840) and wider, the bottom {@link HomeTabBar} below it, and the page in the `<main>`
 * landmark between. There is no top bar and no drawer: each page's large title is its H1 (`LargeTitleHeader`).
 *
 * `<main>` is the `main` container every page queries; its gutters are padding, so a query reads the content box. Below
 * `nav` its foot reserves the tab bar plus the floating create button's room (`--fab-reserved-bottom`, 88 px from
 * `@commise/ui`'s theme). The document's `scroll-padding-bottom` adds `--foot-reserve` (`globals.css`), which holds
 * that room only while something floats at the foot, so a focused last card is never hidden (SC 2.4.11). A page adds the
 * showing snackbar's room to that foot; a focused task's `<main>` reserves nothing, and its content holds the room
 * (`@commise/ui`'s `snackbarRoom`). `data-snackbar-page` tells the snackbar host that this is the page.
 * `--bottom-chrome` — the tab bar's height, 0 from `nav` and on a focused task — is what the floating button,
 * "Back to top" and the snackbar stand on.
 *
 * A pushed page (`PushedPageFrame`) pins a Back bar over the top below `nav`. `<main>` takes the bar's height as its top
 * padding on such a page (`--main-top`, `globals.css`), so the notice below sits under the bar, and it offers the frame a
 * slot ahead of the notice, so Back also comes first in reading and focus order.
 *
 * The sidebar's collapse comes from `useSidebarPreference`, which holds it above every page.
 *
 * ⚠️ RENDER about data: the profile arrives from `AppShell`, which is where data enters the chrome.
 * @pattern Provider — supplies the main element and the pinned-bar slot to the pages under the shell
 */
import type { HomeNavItemId } from '@commise/features-core';
import { PopupInsetsProvider, useResizeWatchAll } from '@commise/ui/popup-insets';
import { MainElementContext } from '@commise/ui/main-element';
import { PinnedBarSlotContext } from '@commise/ui/pushed-page';
import { useCallback, useMemo, useState, type JSX, type ReactNode } from 'react';

import type { WebChromeMessages } from '@/i18n/messages';

import { HomeSidebar } from './HomeSidebar';
import { HomeTabBar } from './HomeTabBar';
import type { ProfileEntry } from '@commise/features-core';
import { useSidebarPreference } from './sidebarPreferenceContext';
import { mainColumnOf } from './mainColumn';
import { tabBarInsets } from './tabBarInsets';

/** Props for {@link HomeChrome}. */
export interface HomeChromeProps {
    readonly chrome: WebChromeMessages;
    readonly locale: string;
    readonly liveCapabilities: readonly string[];
    readonly activeId: HomeNavItemId | null;
    /** The profile read, for the sidebar's profile row. */
    readonly profile: ProfileEntry;
    /** The sidebar's New recipe control, for each of its two widths. */
    readonly newRecipe: (collapsed: boolean) => ReactNode;
    /**
     * Whether this page OWNS the bottom edge: a focused task with its own pinned action bar (the recipe wizard). The tab
     * bar and a pinned action bar cannot share the foot, and leaving a task mid-way from under its own controls is the
     * wrong affordance, so the bar is suppressed rather than restacked.
     */
    readonly focusedTask?: boolean;
    /**
     * The connectivity and unsynced-work notice (build spec §3.8). It sits at the top of `<main>`, sticky from `nav`, so
     * it never pushes the sidebar down; on a focused task it scrolls away with the page, under the task's own header.
     */
    readonly syncNotice?: ReactNode;
    readonly children: ReactNode;
}

/**
 * The web app shell.
 *
 * @param props - The copy, locale, capabilities, active destination, profile, New recipe and the page.
 * @returns The sidebar, the page in `<main>`, and the tab bar.
 * @componentKind orchestration
 */
export function HomeChrome({
    chrome,
    locale,
    liveCapabilities,
    activeId,
    profile,
    newRecipe,
    focusedTask = false,
    syncNotice,
    children,
}: HomeChromeProps): JSX.Element {
    const { collapsed, toggle } = useSidebarPreference();
    // The laid-out tab bar, held as state by a callback ref, and the reader the design system's popups call as they
    // place themselves. A new reader only when the bar node changes.
    const [tabBar, setTabBar] = useState<HTMLElement | null>(null);
    const readInsets = useCallback(() => tabBarInsets(tabBar), [tabBar]);
    // The slot a pushed page draws its pinned bar into: the first thing in `<main>`, ahead of the notice, so Back comes
    // before the notice in reading and focus order as it does on the screen (a bar drawn by the page would come after).
    const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
    // This `<main>`, handed to the page, so a page sizing itself to the main column measures THIS element and never the
    // document's first `<main>`, which during a load can be a hidden one (`@commise/ui/main-element`).
    const [mainElement, setMainElement] = useState<HTMLElement | null>(null);
    // Where `<main>` sits across the viewport, for the snackbar to centre over, and one watch over the tab bar and
    // `<main>`: at the width the sidebar shows the tab bar is hidden, and a sidebar collapse resizes only `<main>`.
    const readColumn = useCallback(
        () => mainColumnOf(mainElement, document.documentElement.clientWidth),
        [mainElement],
    );
    const resizeNodes = useMemo(() => [tabBar, mainElement], [tabBar, mainElement]);
    const watchInsets = useResizeWatchAll(resizeNodes);

    // Transparent, so the `body` canvas wash shows through (issue #145): one canvas, defined in the token layer.
    return (
        <div
            className={`flex min-h-dvh ${
                focusedTask
                    ? '[--bottom-chrome:0px]'
                    : '[--bottom-chrome:calc(4rem+env(safe-area-inset-bottom))] nav:[--bottom-chrome:0px]'
            }`}
        >
            <HomeSidebar
                chrome={chrome}
                locale={locale}
                liveCapabilities={liveCapabilities}
                activeId={activeId}
                profile={profile}
                collapsed={collapsed}
                onToggleCollapse={toggle}
                newRecipe={newRecipe(collapsed)}
            />

            <main
                data-snackbar-page
                ref={setMainElement}
                className={`@container/main min-w-0 flex-1 ${
                    focusedTask
                        ? // The task's frame runs edge to edge and owns its gutter: `main`'s gutter and top padding drew the
                          // editor as an inset card (F15). Its own bar is `sticky` in the form column, so it already
                          // takes its place in the flow and pads the safe area itself: `main` reserves nothing (E21).
                          // The frame holds the snackbar's room itself: room under `main` would lift its bar under the
                          // snackbar.
                          ''
                        : 'px-4 pt-[var(--main-top)] medium:px-6 nav:px-8 nav:pb-[calc(--spacing(8)+var(--snackbar-room,0px))] pb-[calc(var(--bottom-chrome)+var(--fab-reserved-bottom)+var(--snackbar-room,0px))]'
                }`}
            >
                <MainElementContext value={mainElement}>
                    <PopupInsetsProvider reader={readInsets} watch={watchInsets} column={readColumn}>
                        <PinnedBarSlotContext value={barSlot}>
                            {/* Empty: the bar is `fixed`, so the slot takes no room. */}
                            <div ref={setBarSlot} />
                            {syncNotice === undefined ? null : (
                                // The notice carries its own side padding; `main`'s gutter already provides it on a page.
                                <div
                                    className={
                                        focusedTask
                                            ? ''
                                            : 'nav:sticky nav:top-0 nav:z-10 [&_[role=status]]:px-0 [&_[role=status]>div]:mb-4'
                                    }
                                >
                                    {syncNotice}
                                </div>
                            )}
                            {children}
                        </PinnedBarSlotContext>
                    </PopupInsetsProvider>
                </MainElementContext>
            </main>

            {focusedTask ? null : (
                <HomeTabBar
                    ref={setTabBar}
                    chrome={chrome}
                    locale={locale}
                    liveCapabilities={liveCapabilities}
                    activeId={activeId}
                    profile={profile}
                />
            )}
        </div>
    );
}
