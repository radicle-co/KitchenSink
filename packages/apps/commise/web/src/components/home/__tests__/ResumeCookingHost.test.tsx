import type { ResumeSectionProps } from '@commise/features-cooking/home';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const section = vi.hoisted(() => ({ props: null as ResumeSectionProps | null, offline: false }));
const push = vi.hoisted(() => vi.fn());
const session = vi.hoisted((): { claimed: string | undefined; loading: boolean } => ({
    claimed: 'usr_1',
    loading: false,
}));

vi.mock('@commise/features-cooking/home', async (importOriginal) => {
    const { createContext, useContext } = await import('react');
    const ResumeOfflineContext = createContext(false);

    return {
        useAppReturns: (await importOriginal<typeof import('@commise/features-cooking/home')>()).useAppReturns,
        ResumeOfflineContext,
        ResumeSection: (props: ResumeSectionProps) => {
            section.props = props;
            section.offline = useContext(ResumeOfflineContext);

            return <h2>open dishes</h2>;
        },
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@commise/i18n/react', () => ({ useRouteLocale: () => 'en-US' }));
vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ sessionClaims: { appUserId: session.claimed } }) }));
vi.mock('@/hooks/useUserProfile', () => ({
    useUserProfile: () => ({
        data: session.loading ? undefined : { user: { id: 'usr_1' } },
        isLoading: session.loading,
    }),
}));

const { ResumeCookingHost } = await import('../ResumeCookingHost');
const { HOME_WIDGETS_ID } = await import('../homeIds');

const drawn = (): ResumeSectionProps => {
    if (section.props === null) {
        throw new Error('the section was not drawn');
    }

    return section.props;
};

const appFocus = (focused: boolean): void => {
    act(() => {
        focusManager.setFocused(focused);
    });
};

describe('ResumeCookingHost (web)', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        focusManager.setFocused();
        onlineManager.setOnline(true);
        push.mockClear();
        Object.assign(session, { claimed: 'usr_1', loading: false });
    });

    it('gives the section the routes of a dish, and goes there on a press', () => {
        render(<ResumeCookingHost />);

        expect(drawn().viewer).toEqual({ id: 'usr_1', known: true });
        expect(drawn().recipeHref?.('r 1')).toBe('/en-US/recipes/r%201');
        expect(drawn().cookHref?.('r1')).toBe('/en-US/recipes/r1/cook');

        drawn().onOpenRecipe('r1');
        drawn().onContinue('r1');

        expect(push.mock.calls).toEqual([['/en-US/recipes/r1'], ['/en-US/recipes/r1/cook']]);
    });

    it('says the viewer is not known while the token has no id and the profile loads', () => {
        Object.assign(session, { claimed: undefined, loading: true });
        render(<ResumeCookingHost />);

        expect(drawn().viewer.known).toBe(false);
    });

    it('counts a new visit each time the page is shown again, and not when it is hidden', () => {
        render(<ResumeCookingHost />);

        const first = drawn().visit;

        appFocus(false);
        expect(drawn().visit).toBe(first);

        appFocus(true);
        expect(drawn().visit).toBe(first + 1);
    });

    it('hands the section the network, off and on again', () => {
        render(<ResumeCookingHost />);

        act(() => {
            onlineManager.setOnline(false);
        });
        expect(section.offline).toBe(true);

        act(() => {
            onlineManager.setOnline(true);
        });
        expect(section.offline).toBe(false);
    });

    it('moves the focus to the next widget’s heading after the last card, never to its own', () => {
        render(
            <section id={HOME_WIDGETS_ID}>
                <ResumeCookingHost />
                <h2>Recent recipes</h2>
            </section>,
        );

        act(() => {
            drawn().focusAfterSection();
        });

        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Recent recipes' }));
    });

    it('moves the focus to Home’s title when no widget has a heading', () => {
        render(
            <>
                <h1 id="home-title" tabIndex={-1}>
                    Good evening
                </h1>
                <section id={HOME_WIDGETS_ID}>
                    <ResumeCookingHost />
                </section>
            </>,
        );

        act(() => {
            drawn().focusAfterSection();
        });

        expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    });
});
