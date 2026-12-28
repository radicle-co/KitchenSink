/**
 * {@link SyncNoticeHost} — the notice's wiring (E18). "Back online" needs a past offline spell, which the host keeps; a
 * parked record is not counted as syncing. The mapping itself is `syncNoticeState`'s, covered by its own suite.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useContext, useState, type JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PageTopTakenContext } from '@commise/ui/sync-notice';

import { makeSyncNoticeCopy } from '../__fixtures__/makeSyncNoticeCopy.js';
import { SyncNoticeHost } from '../SyncNoticeHost.js';

const world = vi.hoisted(() => ({
    offline: false,
    windowOpen: false,
    pendingCount: 0,
    failures: [] as readonly unknown[],
    unreadableCount: 0,
}));

vi.mock('@commise/ui/snackbar', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/ui/snackbar')>()),
    useWindowOpen: () => world.windowOpen,
}));
vi.mock('../useIsOffline.js', () => ({ useIsOffline: () => world.offline }));
vi.mock('../syncProvider.js', () => ({
    useSyncQueue: () => ({
        pendingCount: world.pendingCount,
        failures: world.failures,
        unreadableCount: world.unreadableCount,
    }),
}));

const copy = makeSyncNoticeCopy();

afterEach(() => {
    cleanup();
    world.offline = false;
    world.windowOpen = false;
    world.pendingCount = 0;
    world.failures = [];
    world.unreadableCount = 0;
});

function show(): ReturnType<typeof render> {
    return render(<SyncNoticeHost copy={copy} />);
}

describe('SyncNoticeHost', () => {
    it('⛔ says nothing for a write in flight on a connection that never dropped', () => {
        world.pendingCount = 1;
        show();

        expect(screen.queryByText('Back online')).toBeNull();
    });

    it('⛔ says nothing for a parked write: it waits for the cook, it does not sync', () => {
        world.pendingCount = 1;
        world.failures = [{}];
        show();

        expect(screen.queryByText('Back online')).toBeNull();
    });

    it('says "Back online" after an offline spell while its writes go out, then goes quiet when they have gone', () => {
        world.offline = true;
        world.pendingCount = 2;
        const view = show();
        expect(screen.getByText('You’re offline')).toBeTruthy();

        world.offline = false;
        view.rerender(<SyncNoticeHost copy={copy} />);
        expect(screen.getByText('Back online')).toBeTruthy();
        expect(screen.getByText('Syncing 2 changes…')).toBeTruthy();

        world.pendingCount = 0;
        view.rerender(<SyncNoticeHost copy={copy} />);
        expect(screen.queryByText('Back online')).toBeNull();

        // A later write on the same connection is not a reconnection.
        world.pendingCount = 1;
        view.rerender(<SyncNoticeHost copy={copy} />);
        expect(screen.queryByText('Back online')).toBeNull();
    });
});

/**
 * ⛔ THE UNREADABLE-WORK NOTICE (`specSharedSystem.md` §17). Shown while the session's set-asides exceed the count at which
 * the cook dismissed; the host keeps that count as derived state, so a reload that set nothing aside shows nothing.
 */
describe('SyncNoticeHost — unreadable work', () => {
    const TITLE = 'Some work on this device couldn’t be opened';

    it('says nothing when nothing was set aside this load', () => {
        show();

        expect(screen.queryByText(TITLE)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    });

    it('⛔ shows the card, with no count and a Dismiss, when this load set work aside', () => {
        world.unreadableCount = 1;
        show();

        expect(screen.getByText(TITLE)).toBeTruthy();
        expect(screen.getByText('We can’t show it or send it, and it can’t be recovered.')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    });

    it('⛔ Dismiss hides it, and it stays hidden across re-renders with the same count', () => {
        world.unreadableCount = 1;
        const view = show();

        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        view.rerender(<SyncNoticeHost copy={copy} />);

        expect(screen.queryByText(TITLE)).toBeNull();
    });

    it('⛔ a later set-aside in the same session shows it again', () => {
        world.unreadableCount = 1;
        const view = show();
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

        world.unreadableCount = 2;
        view.rerender(<SyncNoticeHost copy={copy} />);

        expect(screen.getByText(TITLE)).toBeTruthy();
    });

    it('⛔ a session-end reset does not leave the old dismissal hiding the next session`s first set-aside', () => {
        world.unreadableCount = 2;
        const view = show();
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

        world.unreadableCount = 0;
        view.rerender(<SyncNoticeHost copy={copy} />);
        world.unreadableCount = 1;
        view.rerender(<SyncNoticeHost copy={copy} />);

        expect(screen.getByText(TITLE)).toBeTruthy();
    });

    it('⛔ offline plus a set-aside renders both, the unreadable card ABOVE the sync notice', () => {
        world.unreadableCount = 1;
        world.offline = true;
        show();

        const unreadable = screen.getByText(TITLE);
        const offline = screen.getByText('You’re offline');

        expect(unreadable.compareDocumentPosition(offline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('⛔ the sync notice still offers no control while the unreadable one does', () => {
        world.offline = true;
        show();

        expect(screen.queryByRole('button')).toBeNull();
    });

    it('does not move focus when the card arrives', () => {
        const view = show();

        act(() => {
            world.unreadableCount = 1;
            view.rerender(<SyncNoticeHost copy={copy} />);
        });

        expect(document.activeElement).toBe(document.body);
    });
});

/** The cooking form shows the title alone while offline, and never a count or "Back online". */
describe('SyncNoticeHost — cooking form', () => {
    const cooking = () => <SyncNoticeHost copy={copy} form="cooking" />;

    it('⛔ shows the title and no count while offline with writes waiting', () => {
        world.offline = true;
        world.pendingCount = 3;
        render(cooking());

        expect(screen.getByText('You’re offline')).toBeTruthy();
        expect(screen.queryByText(/saved here/u)).toBeNull();
        expect(screen.getByRole('status', { name: 'Sync status' }).querySelectorAll('p')).toHaveLength(1);
    });

    it('⛔ reconnecting is quiet: no "Back online" and no syncing message at any point', () => {
        world.offline = true;
        world.pendingCount = 2;
        const view = render(cooking());
        expect(screen.getByText('You’re offline')).toBeTruthy();

        world.offline = false;
        view.rerender(cooking());

        expect(screen.queryByText('Back online')).toBeNull();
        expect(screen.queryByText(/Syncing/u)).toBeNull();
        expect(screen.getByRole('status', { name: 'Sync status' }).textContent).toBe('');
    });

    it('⛔ a dismissal made in the app form survives a switch to cooking and back', () => {
        world.unreadableCount = 1;
        const view = show();
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

        view.rerender(cooking());
        view.rerender(<SyncNoticeHost copy={copy} />);

        expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    });

    it('⛔ draws no unreadable-work card while cooking, and the app form shows it again afterwards', () => {
        world.unreadableCount = 1;
        const view = render(cooking());

        expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();

        view.rerender(<SyncNoticeHost copy={copy} />);

        expect(screen.getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    });

    it('defaults to the app form: the count shows without a form prop', () => {
        world.offline = true;
        world.pendingCount = 3;
        show();

        expect(screen.getByText('3 changes are saved here.')).toBeTruthy();
    });
});

describe('SyncNoticeHost under an open window', () => {
    it('goes quiet in the cooking form: the window speaks the title, so the page notice must not', () => {
        world.offline = true;
        world.windowOpen = true;
        render(<SyncNoticeHost copy={copy} form="cooking" />);

        // Kills: a host that never passes `quiet`, which makes the page notice and the window speak the title twice.
        expect(screen.queryByRole('status', { name: 'Sync status' })).toBeNull();
        expect(screen.getByText('You’re offline')).toBeDefined();
    });

    it('stays a status region in the cooking form while no window is open', () => {
        world.offline = true;
        render(<SyncNoticeHost copy={copy} form="cooking" />);

        // Kills: a host that is quiet whenever it is offline.
        expect(screen.getByRole('status', { name: 'Sync status' })).toBeDefined();
    });

    it('stays a status region in the app form even with a window open', () => {
        world.offline = true;
        world.windowOpen = true;
        render(<SyncNoticeHost copy={copy} />);

        // Kills: quiet in the app form, which has no window announcement and would be silent to the cook.
        expect(screen.getByRole('status', { name: 'Sync status' })).toBeDefined();
    });
});

/** `docs/design/offlineNotice.md` §7: a notice above the page takes the top inset, and the page must not pad it again. */
describe('SyncNoticeHost — the page below it', () => {
    function Page(): JSX.Element {
        const [opens, setOpens] = useState(0);

        return (
            <button
                type="button"
                onClick={() => {
                    setOpens(opens + 1);
                }}
            >
                {`top taken: ${String(useContext(PageTopTakenContext))}, opens: ${String(opens)}`}
            </button>
        );
    }

    const page = (
        <SyncNoticeHost copy={copy}>
            <Page />
        </SyncNoticeHost>
    );

    it('⛔ tells the page the top is taken only while a notice shows, and never remounts it', () => {
        const view = render(page);
        fireEvent.click(screen.getByRole('button', { name: 'top taken: false, opens: 0' }));

        world.offline = true;
        view.rerender(
            <SyncNoticeHost copy={copy}>
                <Page />
            </SyncNoticeHost>,
        );
        expect(screen.getByRole('button', { name: 'top taken: true, opens: 1' })).toBeTruthy();

        world.offline = false;
        view.rerender(
            <SyncNoticeHost copy={copy}>
                <Page />
            </SyncNoticeHost>,
        );
        expect(screen.getByRole('button', { name: 'top taken: false, opens: 1' })).toBeTruthy();
    });

    it('tells the page so for the unreadable-work card too', () => {
        world.unreadableCount = 1;
        render(page);

        expect(screen.getByRole('button', { name: 'top taken: true, opens: 0' })).toBeTruthy();
    });
});
