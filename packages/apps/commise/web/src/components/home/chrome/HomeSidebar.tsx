'use client';

/**
 * @module home/chrome/HomeSidebar — the web sidebar at `nav` (840 px) and wider (`docs/design/uiOverhaul/buildSpec.md`
 * §3.2; ownerDecisions D5). It replaces the tab bar there. Sticky and full height, so it never scrolls away; its list
 * scrolls inside it if it is ever taller than the window. A flat `paper` panel over the canvas wash with no blur:
 * nothing scrolls under it, so glass would only cost a compositing pass (`modernizeA.md` §5).
 *
 * Top to bottom: the profile row, in the 64 px first row the "Commise" wordmark used to hold (a 32 px avatar and the
 * cook's name, to Profile, in the active style of a nav row on /profile; owner ruling 2026-11-11, N3); **New recipe**
 * (`newRecipe`, one tap to the editor since slice 8); the destinations (`resolveHomeNav`, without You, which this row
 * IS); the collapse control on the foot. 256 px expanded, 80 px collapsed. Collapsed is a visual state, not an information state: each control keeps its
 * accessible name.
 *
 * Every fact arrives in props; the collapse is the parent's state.
 */
import { NAV_ITEM_GLYPH, initialsFor, resolveHomeNav, type HomeNavItemId } from '@commise/features-core';
import { AvatarDisc } from '@commise/ui/avatar';
import { Icon } from '@commise/ui/icon';
import { Tooltip } from '@commise/ui/tooltip';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { Route } from 'next';
import Link from 'next/link';
import type { JSX, ReactNode } from 'react';

import type { WebChromeMessages } from '@/i18n/messages';

import { homeNavHref } from './navHref';
import { profileLabelOf, type ProfileEntry } from '@commise/features-core';

/** Props for {@link HomeSidebar}. */
export interface HomeSidebarProps {
    readonly chrome: WebChromeMessages;
    readonly locale: string;
    readonly liveCapabilities: readonly string[];
    /** The active destination, marked `aria-current`; `null` on a page that is none of them. `you` marks the profile row. */
    readonly activeId: HomeNavItemId | null;
    /** The profile read, for the profile row. */
    readonly profile: ProfileEntry;
    /** Whether the sidebar is collapsed to the 80 px rail. */
    readonly collapsed: boolean;
    readonly onToggleCollapse: () => void;
    /** The New recipe control, drawn for the current width (the full-width button, or the rail's round one). */
    readonly newRecipe: ReactNode;
}

/** A 44 px row's shape, shared by the destinations and the profile row. */
const ROW_CLASS = `flex min-h-11 items-center gap-3 rounded-md px-3 text-label ${FOCUS_RING_CLASS.offset}`;

/**
 * A collapsed row's visual label. The rail is 80 px and clips anything past its edge, so the label is the design
 * system's portalled `Tooltip` (W-02). Expanded, the row draws its own words and there is nothing to add. The row keeps
 * its accessible name either way; the tip is for sight only.
 *
 * @param props - Whether the rail is collapsed, the words, and the row.
 * @returns The row, wrapped for collapsed.
 */
function RailTip({
    collapsed,
    label,
    children,
}: {
    readonly collapsed: boolean;
    readonly label: string;
    readonly children: ReactNode;
}): JSX.Element {
    return collapsed ? (
        <Tooltip label={label} side="end" fill>
            {children}
        </Tooltip>
    ) : (
        <>{children}</>
    );
}

/**
 * The web sidebar.
 *
 * @param props - The copy, locale, live capabilities, active destination, profile read, collapse state and New recipe.
 * @returns The sticky navigation sidebar (hidden below `nav`).
 * @componentKind render
 */
export function HomeSidebar({
    chrome,
    locale,
    liveCapabilities,
    activeId,
    profile,
    collapsed,
    onToggleCollapse,
    newRecipe,
}: HomeSidebarProps): JSX.Element {
    const profileLabel = profileLabelOf(chrome, profile.name);
    const profileActive = activeId === 'you';

    return (
        <div
            data-collapsed={collapsed ? 'true' : 'false'}
            className={`sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto border-e border-line-divider bg-paper/70 nav:flex ${
                collapsed ? 'w-20 items-center' : 'w-64'
            }`}
        >
            <div className={`flex h-16 shrink-0 items-center ${collapsed ? 'justify-center' : 'px-3'}`}>
                <RailTip collapsed={collapsed} label={profileLabel}>
                    <Link
                        href={`/${locale}/profile` as Route}
                        aria-label={profileLabel}
                        aria-current={profileActive ? 'page' : undefined}
                        className={`${ROW_CLASS} relative min-w-0 flex-1 ${collapsed ? 'justify-center' : ''} ${
                            profileActive
                                ? 'bg-selected-fill font-semibold text-ink'
                                : `text-ink ${PRESS_FILL_CLASS.pointer}`
                        }`}
                    >
                        <span
                            aria-hidden="true"
                            className={`absolute inset-y-2 start-0 w-[3px] rounded-e-full ${profileActive ? 'bg-here-bar' : ''}`}
                        />
                        <AvatarDisc status={profile.status} initials={initialsFor(profile.name)} />
                        {collapsed ? null : (
                            <span className="min-w-0 truncate">{profile.name ?? chrome.profileButtonNoName}</span>
                        )}
                    </Link>
                </RailTip>
            </div>

            <div className={collapsed ? 'flex justify-center px-3 pb-3' : 'px-4 pb-3'}>{newRecipe}</div>

            <nav aria-label={chrome.primaryNavLabel} className="flex flex-col gap-1 px-3">
                {resolveHomeNav(liveCapabilities).map((item) => {
                    // You is the profile row above, not a second entry here.
                    if (item.id === 'you') {
                        return null;
                    }

                    const href = homeNavHref(item.id, locale);
                    const active = item.id === activeId;
                    const label = chrome.destinations[item.id];

                    if (href === undefined) {
                        return null;
                    }

                    return (
                        <RailTip key={item.id} collapsed={collapsed} label={label}>
                            <Link
                                href={href}
                                aria-label={collapsed ? label : undefined}
                                aria-current={active ? 'page' : undefined}
                                className={`${ROW_CLASS} relative ${collapsed ? 'justify-center' : ''} ${
                                    active
                                        ? 'bg-selected-fill font-semibold text-ink'
                                        : `text-ink-muted ${PRESS_FILL_CLASS.pointer} hover:text-ink`
                                }`}
                            >
                                <span
                                    aria-hidden="true"
                                    className={`absolute inset-y-2 start-0 w-[3px] rounded-e-full ${active ? 'bg-here-bar' : ''}`}
                                />
                                <Icon name={NAV_ITEM_GLYPH[item.id]} size={24} />
                                {collapsed ? null : <span>{label}</span>}
                            </Link>
                        </RailTip>
                    );
                })}
            </nav>

            {/* The foot: `mt-auto` is on a wrapper of its own, because the Tooltip's wrapper would otherwise take the margin. */}
            <div className="mt-auto">
                <RailTip collapsed={collapsed} label={chrome.expandNav}>
                    <button
                        type="button"
                        onClick={onToggleCollapse}
                        aria-expanded={!collapsed}
                        aria-label={collapsed ? chrome.expandNav : undefined}
                        className={`${ROW_CLASS} mx-3 mb-3 text-ink-muted ${PRESS_FILL_CLASS.pointer} hover:text-ink ${
                            collapsed ? 'justify-center' : ''
                        }`}
                    >
                        <span className={`inline-flex ${collapsed ? 'rotate-180' : ''}`}>
                            <Icon name="chevronsLeft" size={24} />
                        </span>
                        {collapsed ? null : <span>{chrome.collapseNav}</span>}
                    </button>
                </RailTip>
            </div>
        </div>
    );
}
