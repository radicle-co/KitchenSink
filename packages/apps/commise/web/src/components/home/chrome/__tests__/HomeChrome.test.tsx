// @vitest-environment jsdom
/**
 * The web app shell (`buildSpec.md` §3.2; slice 3): no top bar and no drawer; the sidebar and the tab bar switch at
 * `nav`; `<main>` is the `main` container and reserves the bar plus the floating button; `--bottom-chrome` is the bar's
 * height below `nav` and 0 from it or on a focused task, where the tab bar is gone; and the collapse writes its cookie.
 */
import '@commise/ui/testing/resize-observer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { use, type ReactNode } from 'react';

import { homeMessages } from '@commise/features-core/home';
import { RECIPE_HOME_WIDGET_CAPABILITY } from '@commise/features-recipes';
import { MainElementContext } from '@commise/ui/main-element';
import { PushedPageFrame } from '@commise/ui/pushed-page';
import { ScrollHost } from '@commise/ui/scroll-host';
import { SnackbarHost, useSnackbar } from '@commise/ui/snackbar';
import { reportResizeOf, resizeObserver } from '@commise/ui/testing/resize-observer';

import { webMessages } from '@/i18n/messages';

import { HomeChrome } from '../HomeChrome';
import { SIDEBAR_COOKIE } from '../sidebarPreference';
import { SidebarPreferenceProvider } from '../sidebarPreferenceContext';

vi.mock('next/navigation', () => ({ usePathname: () => '/en-US' }));

const chrome = { ...homeMessages.en.chrome, ...webMessages.en.home.chrome };

beforeEach(() => {
    document.cookie = `${SIDEBAR_COOKIE}=; max-age=0; path=/`;
});
afterEach(cleanup);

const renderChrome = ({
    focusedTask = false,
    collapsed = false,
    syncNotice,
}: { focusedTask?: boolean; collapsed?: boolean; syncNotice?: ReactNode } = {}) =>
    render(
        <SidebarPreferenceProvider collapsed={collapsed}>
            <ScrollHost>
                <HomeChrome
                    chrome={chrome}
                    locale="en-US"
                    liveCapabilities={[RECIPE_HOME_WIDGET_CAPABILITY]}
                    activeId="home"
                    profile={{ status: 'ready', name: 'Eliza' }}
                    focusedTask={focusedTask}
                    {...(syncNotice === undefined ? {} : { syncNotice })}
                    newRecipe={(railed): ReactNode => <button type="button">{railed ? 'rail' : 'New recipe'}</button>}
                >
                    <h1>Page</h1>
                </HomeChrome>
            </ScrollHost>
        </SidebarPreferenceProvider>,
    );

describe('HomeChrome (web)', () => {
    it('has no top bar, no hamburger and no drawer', () => {
        renderChrome();

        expect(screen.queryByRole('banner')).toBeNull();
        expect(screen.queryByRole('button', { name: /navigation/i })).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    });

    it('feeds the ONE profile read to the sidebar’s first row and the tab bar’s You disc (owner ruling 2026-11-11, N3)', () => {
        renderChrome();

        const [sidebarNav, tabBar] = screen.getAllByRole('navigation');
        const row = screen.getByRole('link', { name: 'Profile, Eliza' });

        expect(row.querySelector('.size-8')?.textContent).toBe('E');
        expect(tabBar?.querySelector('[data-avatar-disc]')?.textContent).toBe('E');
        expect(sidebarNav).toBeTruthy();
    });

    it('renders both navigations, which CSS switches at nav: the sidebar from 840, the tab bar below', () => {
        renderChrome();

        // Both landmarks are named "Main"; only one is ever displayed, because CSS switches them at `nav`.
        const [sidebarNav, tabBar] = screen.getAllByRole('navigation');

        expect(sidebarNav?.parentElement?.className).toContain('nav:flex');
        expect(tabBar?.hasAttribute('data-tab-bar')).toBe(true);
        expect(tabBar?.className).toContain('nav:hidden');
    });

    it('makes <main> the main container, with the gutters as padding and the bar plus the button reserved at its foot', () => {
        renderChrome();
        const main = screen.getByRole('main');

        expect(main.className).toContain('@container/main');
        expect(main.className).toContain('px-4');
        expect(main.className).toContain('nav:px-8');
        // One padding-bottom: the reserve plus the snackbar's room (plan 0014 revision 4).
        expect(main.className.split(/\s+/u).filter((utility) => utility.startsWith('pb-'))).toStrictEqual([
            'pb-[calc(var(--bottom-chrome)+var(--fab-reserved-bottom)+var(--snackbar-room,0px))]',
        ]);
        expect(main.className).toContain('nav:pb-[calc(--spacing(8)+var(--snackbar-room,0px))]');
    });

    it('sets --bottom-chrome to the tab bar below nav and 0 from it', () => {
        const { container } = renderChrome();

        expect(container.firstElementChild?.className).toContain(
            '[--bottom-chrome:calc(4rem+env(safe-area-inset-bottom))]',
        );
        expect(container.firstElementChild?.className).toContain('nav:[--bottom-chrome:0px]');
    });

    it('drops the tab bar and zeroes --bottom-chrome on a focused task, whose own bar owns the foot', () => {
        const { container } = renderChrome({ focusedTask: true });

        expect(document.querySelector('[data-tab-bar]')).toBeNull();
        expect(container.firstElementChild?.className).toContain('[--bottom-chrome:0px]');
    });

    // F15 (`evaluateFinal.md`): `<main>`'s gutter and top padding framed the editor as an inset card. A focused task's
    // frame runs edge to edge (its header is a bar at the top edge, `buildSpec.md` §7.1) and owns its inner gutter.
    it('gives a focused task the whole main box: no gutter and no top padding', () => {
        renderChrome({ focusedTask: true });

        const main = screen.getByRole('main').className.split(/\s+/u);

        expect(main.filter((utility) => /^(?:\S+:)?(?:px|pt)-/u.test(utility))).toStrictEqual([]);
    });

    /**
     * E21: the editor's action bar is `sticky bottom-0` inside its form column, so it already takes its own place in the
     * flow. A bottom padding on `<main>` left 96 px of canvas under it at the end of the page.
     */
    it('⛔ reserves only the snackbar’s room at the foot of a focused task: its own bar owns the foot', () => {
        renderChrome({ focusedTask: true });

        const main = screen.getByRole('main').className.split(/\s+/u);

        expect(main.filter((utility) => /^(?:\S+:)?pb-/u.test(utility))).toStrictEqual([
            'pb-[calc(0px+var(--snackbar-room,0px))]',
        ]);
    });

    // REWRITTEN for the designer ruling of 2026-11-01 (`nativeBoards/designAnswers.md`): the room for the floating
    // button is the theme's `--fab-reserved-bottom` (88: its height, its margin and 16, as on native). It was a `6.5rem`
    // literal, 104 px, which had drifted from the 88 its comments named.
    it.each([
        ['a page', false],
        ['a focused task', true],
    ])('marks <main> as the content of %s, which the snackbar makes room for', (_name, focusedTask) => {
        renderChrome({ focusedTask });

        expect(screen.getByRole('main').hasAttribute('data-snackbar-page')).toBe(true);
    });

    it('keeps the foot reserved for the tab bar and the floating button on every other page', () => {
        renderChrome();
        const main = screen.getByRole('main').className.split(/\s+/u);

        expect(main).toContain('pb-[calc(var(--bottom-chrome)+var(--fab-reserved-bottom)+var(--snackbar-room,0px))]');
        expect(main.filter((utility) => /^(?:\S+:)?pb-.*\d(?:\.\d+)?rem/u.test(utility))).toStrictEqual([]);
    });

    /**
     * P5: the sync notice rendered above the whole shell, so going offline pushed the sidebar and the page down together.
     * Build spec §3.8: it sits at the top of `<main>`, sticky from 840.
     */
    describe('the sync notice (P5)', () => {
        const notice = <div role="status" aria-label="Sync status" />;

        it('⛔ renders at the top of <main>, before the page, and nowhere in the sidebar', () => {
            renderChrome({ syncNotice: notice });
            const main = screen.getByRole('main');
            const region = screen.getByRole('status', { name: 'Sync status' });

            expect(main.contains(region)).toBe(true);
            expect(region.compareDocumentPosition(screen.getByRole('heading', { name: 'Page' }))).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
            // The sidebar's box (the `nav:flex` wrapper of the first navigation) holds none of it.
            expect(screen.getAllByRole('navigation')[0]?.parentElement?.contains(region)).toBe(false);
        });

        it('sticks to the top of <main> from nav on a page, and scrolls away on a focused task', () => {
            const { unmount } = renderChrome({ syncNotice: notice });
            expect(screen.getByRole('status', { name: 'Sync status' }).parentElement?.className).toContain(
                'nav:sticky',
            );
            unmount();

            renderChrome({ focusedTask: true, syncNotice: notice });
            expect(screen.getByRole('status', { name: 'Sync status' }).parentElement?.className).not.toContain(
                'sticky',
            );
        });

        it('⛔ a pushed page’s Back comes BEFORE the notice in the DOM, because the shell offers the frame a slot ahead of it', () => {
            render(
                <SidebarPreferenceProvider collapsed={false}>
                    <ScrollHost>
                        <HomeChrome
                            chrome={chrome}
                            locale="en-US"
                            liveCapabilities={[RECIPE_HOME_WIDGET_CAPABILITY]}
                            activeId="home"
                            profile={{ status: 'ready', name: 'Eliza' }}
                            focusedTask={false}
                            syncNotice={notice}
                            newRecipe={(): ReactNode => <button type="button">New recipe</button>}
                        >
                            <PushedPageFrame
                                back={{ label: 'Back to Profile', parent: 'Profile', onPress: () => undefined }}
                                headingId="page-title"
                            >
                                {() => <h1 id="page-title">Page</h1>}
                            </PushedPageFrame>
                        </HomeChrome>
                    </ScrollHost>
                </SidebarPreferenceProvider>,
            );
            const main = screen.getByRole('main');
            const back = screen.getByRole('button', { name: 'Back to Profile', hidden: true });
            const region = screen.getByRole('status', { name: 'Sync status' });

            expect(main.contains(back)).toBe(true);
            expect(back.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(region.compareDocumentPosition(screen.getByRole('heading', { name: 'Page' }))).toBe(
                Node.DOCUMENT_POSITION_FOLLOWING,
            );
        });

        it('draws nothing extra when the shell is given none', () => {
            renderChrome();

            expect(screen.queryByRole('status')).toBeNull();
        });
    });

    it('keeps the page gutter and top padding on every other page', () => {
        renderChrome();

        expect(screen.getByRole('main').className.split(/\s+/u)).toEqual(
            expect.arrayContaining(['px-4', 'pt-[var(--main-top)]']),
        );
    });

    it('starts from the server-read preference and writes the collapse to its cookie', () => {
        renderChrome({ collapsed: true });

        expect(screen.getByRole('button', { name: 'rail' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));

        expect(screen.getByRole('button', { name: 'New recipe' })).toBeTruthy();
        expect(document.cookie).toContain(`${SIDEBAR_COOKIE}=expanded`);

        fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
        expect(document.cookie).toContain(`${SIDEBAR_COOKIE}=collapsed`);
    });
});

// ⛔ A page measures ITS `<main>`, never the document's first one: during a load the document held a second, hidden
// `<main>` (0 px wide) ahead of the shell's, and Discover's filter panel stayed a Filters button at 1440 px because the
// container-class hook measured that one (`useMainContainerClass.test.tsx` has the measured history).
describe('HomeChrome (web) — the <main> it hands its page', () => {
    it('provides its own <main> element to the page through MainElementContext', () => {
        const seen: (HTMLElement | null)[] = [];

        const Page = (): ReactNode => {
            seen.push(use(MainElementContext) ?? null);

            return <h1>Page</h1>;
        };

        render(
            <SidebarPreferenceProvider collapsed={false}>
                <ScrollHost>
                    <HomeChrome
                        chrome={chrome}
                        locale="en-US"
                        liveCapabilities={[RECIPE_HOME_WIDGET_CAPABILITY]}
                        activeId="home"
                        profile={{ status: 'ready', name: 'Eliza' }}
                        newRecipe={(): ReactNode => <button type="button">New recipe</button>}
                    >
                        <Page />
                    </HomeChrome>
                </ScrollHost>
            </SidebarPreferenceProvider>,
        );

        expect(seen.at(-1)).toBe(screen.getByRole('main'));
    });
});

describe('HomeChrome (web) — the snackbar follows the tab bar while it shows', () => {
    const ShowButton = (): ReactNode => {
        const { show } = useSnackbar();

        return (
            <button type="button" onClick={() => show({ message: 'Removed Pasta' })}>
                show
            </button>
        );
    };

    afterEach(() => {
        resizeObserver.observed.clear();
        vi.restoreAllMocks();
    });

    it('sits 16 above the bar, and moves with the bar when it grows after the snackbar showed', () => {
        let barHeight = 64;

        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
            () => ({ height: barHeight }) as DOMRect,
        );
        render(
            <SnackbarHost>
                <ShowButton />
                <SidebarPreferenceProvider collapsed={false}>
                    <ScrollHost>
                        <HomeChrome
                            chrome={chrome}
                            locale="en-US"
                            liveCapabilities={[RECIPE_HOME_WIDGET_CAPABILITY]}
                            activeId="home"
                            profile={{ status: 'ready', name: 'Eliza' }}
                            newRecipe={(): ReactNode => <span />}
                        >
                            <h1>Page</h1>
                        </HomeChrome>
                    </ScrollHost>
                </SidebarPreferenceProvider>
            </SnackbarHost>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'show' }));

        expect(screen.getAllByRole('status')[0]?.style.bottom).toBe('80px');

        barHeight = 128;
        act(() => {
            reportResizeOf(resizeObserver.observed);
        });

        // Kills: a shell that never tells the host its bar resized, which leaves the snackbar over the tab icons.
        expect(screen.getAllByRole('status')[0]?.style.bottom).toBe('144px');
    });
});
