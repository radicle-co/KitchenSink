import type { ResumeSectionProps } from '@commise/features-cooking/home';
import { act, cleanup, render } from '@testing-library/react';
import { useContext, type JSX } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

const section = vi.hoisted(() => ({ props: null as ResumeSectionProps | null, shown: true }));
const session = vi.hoisted(() => ({ claimed: 'usr_1' as string | undefined, loading: false }));
const navigation = vi.hoisted(() => ({ focused: true, focus: null as (() => void) | null }));

vi.mock('@commise/features-cooking/home', async () => {
    const { createContext } = await import('react');
    const ResumeShownContext = createContext(true);

    return {
        ResumeShownContext,
        ResumeSection: (props: ResumeSectionProps): null => {
            section.props = props;
            section.shown = useContext(ResumeShownContext);

            return null;
        },
    };
});
vi.mock('@react-navigation/native', async () => {
    const { useEffect } = await import('react');

    return {
        useIsFocused: () => navigation.focused,
        useFocusEffect: (effect: () => void) => {
            navigation.focus = effect;
            useEffect(effect, [effect]);
        },
    };
});
vi.mock('../../../src/hooks/useSessionClaims.js', () => ({ useSessionClaims: () => ({ appUserId: session.claimed }) }));
vi.mock('../../../src/hooks/useUserProfile.js', () => ({
    useUserProfile: () => ({
        data: session.loading ? undefined : { user: { id: 'usr_1' } },
        isLoading: session.loading,
    }),
}));

const { ResumeCookingHost } = await import('../../../src/components/home/ResumeCookingHost.js');
const { ResumeCookingRoutesContext } = await import('../../../src/components/home/resumeCookingRoutes.js');

const drawn = (): ResumeSectionProps => {
    if (section.props === null) {
        throw new Error('the section was not drawn');
    }

    return section.props;
};

const routes = { onOpenRecipe: vi.fn(), onContinue: vi.fn(), focusAfterSection: vi.fn() };

const tree = (): JSX.Element => (
    <ResumeCookingRoutesContext value={routes}>
        <ResumeCookingHost />
    </ResumeCookingRoutesContext>
);

describe('ResumeCookingHost (mobile)', () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        navigation.focused = true;
        Object.assign(session, { claimed: 'usr_1', loading: false });
    });

    it('gives the section the viewer and where Home’s ways out go', () => {
        render(tree());

        expect(drawn().viewer).toEqual({ id: 'usr_1', known: true });
        expect(drawn()).toMatchObject(routes);
        expect(section.shown).toBe(true);
    });

    it('says the viewer is not known while the token has no id and the profile loads', () => {
        Object.assign(session, { claimed: undefined, loading: true });
        render(tree());

        expect(drawn().viewer.known).toBe(false);
    });

    it('says Home is off the screen while another screen covers it', () => {
        navigation.focused = false;
        render(tree());

        expect(section.shown).toBe(false);
    });

    it('counts a new visit on a return to the tab and on a return to the app', () => {
        const listeners: ((state: AppStateStatus) => void)[] = [];
        vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            listeners.push(listener);

            return { remove: () => {} };
        });
        render(tree());

        const first = drawn().visit;

        act(() => {
            navigation.focus?.();
        });
        expect(drawn().visit).toBe(first + 1);

        act(() => {
            listeners.forEach((listener) => listener('background'));
        });
        expect(drawn().visit).toBe(first + 1);

        act(() => {
            listeners.forEach((listener) => listener('active'));
        });
        expect(drawn().visit).toBe(first + 2);
    });
});
