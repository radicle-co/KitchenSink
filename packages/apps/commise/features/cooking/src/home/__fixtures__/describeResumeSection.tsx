/**
 * @module The cases of Home's section of open dishes, run by the web and the native suite over the real kept store, the
 * real snackbar host of the platform and a fake recipe service.
 */
import { makeCooking, makeTimer, rawKeptDocument, iso, T0 } from '@commise/features-recipes/testing/session';
import { KEPT_KEY_PREFIX } from '@commise/features-recipes/session';
import { SnackbarHost } from '@commise/ui/snackbar';
import { makeRecipeDetail } from '@kitchensink/recipe-core/testing';
import { NotFoundError } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKeptSession } from '../../__fixtures__/makeKeptSession.js';
import { settle } from '../../__fixtures__/settleKept.js';
import { ResumeSection } from '../ResumeSection.js';

const MINUTE = 60_000;

/** What differs between the platforms. */
export interface ResumePlatform {
    readonly name: string;
    /** Native's brings the theme. */
    readonly render: (ui: ReactElement) => unknown;
    /** A native link has no address to be a link by on web, where the name is a button. */
    readonly nameRole: 'button' | 'link';
    readonly openMenu: (trigger: HTMLElement) => void;
    /** Web moves the keyboard's focus; native moves the screen reader's cursor. */
    readonly expectFocusOn: (element: HTMLElement) => void;
}

export function describeResumeSection({ name, render, nameRole, openMenu, expectFocusOn }: ResumePlatform): void {
    beforeEach(() => {
        vi.useFakeTimers({ now: T0 });
    });

    afterEach(() => {
        cleanup();
        onlineManager.setOnline(true);
        vi.useRealTimers();
    });

    const touched = (msAgo: number) => makeCooking({ lastTouch: iso(T0 - msAgo) });

    interface Setup {
        readonly entries: Record<string, ReturnType<typeof makeCooking>>;
        readonly timers?: readonly ReturnType<typeof makeTimer>[];
        readonly missing?: readonly string[];
    }

    async function mount({ entries, timers = [], missing = [] }: Setup) {
        const session = await makeKeptSession(
            new Map([[`${KEPT_KEY_PREFIX}user_1`, rawKeptDocument({ entries, timers: [...timers] })]]),
        );
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeById').mockImplementation(async (id) => {
            if (missing.includes(id)) {
                throw new NotFoundError('gone');
            }

            return makeRecipeDetail({ id, title: `Dish ${id}` });
        });
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const calls = { onContinue: vi.fn(), onOpenRecipe: vi.fn(), focusAfterSection: vi.fn() };

        render(
            <QueryClientProvider client={queryClient}>
                <RecipeServiceProvider client={client}>
                    <session.wrapper>
                        <SnackbarHost>
                            <ResumeSection visit={0} viewer={{ id: 'usr_1', known: true }} {...calls} />
                        </SnackbarHost>
                    </session.wrapper>
                </RecipeServiceProvider>
            </QueryClientProvider>,
        );
        await advance();

        return { ...session, ...calls };
    }

    /** The recipe reads answer through timers. */
    const advance = async () => {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
    };

    const cards = () => screen.queryAllByRole('listitem');

    const press = async (element: HTMLElement) => {
        fireEvent.click(element);
        await advance();
    };

    describe(`ResumeSection (${name})`, () => {
        it('draws nothing at all while no dish is open', async () => {
            await mount({ entries: {} });

            expect(screen.queryByRole('heading')).toBeNull();
            expect(screen.queryByRole('list')).toBeNull();
        });

        it('draws one card with the name, the step, the timer once and the way back in', async () => {
            const { onContinue, onOpenRecipe } = await mount({
                entries: { r1: touched(MINUTE) },
                timers: [makeTimer({ recipeId: 'r1', endsAt: iso(T0 + 43 * MINUTE), origin: { kind: 'added' } })],
            });

            expect(screen.getByRole('heading', { name: 'Pick up where you left off' })).not.toBeNull();
            expect(cards()).toHaveLength(1);
            const card = within(screen.getByRole('listitem'));
            expect(card.getByRole(nameRole, { name: 'Dish r1' })).not.toBeNull();
            expect(card.getByText('43 min')).not.toBeNull();
            expect(card.getAllByText(/^Step \d/)).toHaveLength(1);

            await press(card.getByRole('button', { name: 'Continue cooking Dish r1' }));
            expect(onContinue).toHaveBeenCalledWith('r1');

            await press(card.getByRole(nameRole, { name: 'Dish r1' }));
            expect(onOpenRecipe).toHaveBeenCalledWith('r1');
        });

        it('says a recipe is gone, offers only End, and hands the focus past the section when it was the last card', async () => {
            const { focusAfterSection, kept } = await mount({ entries: { r1: touched(MINUTE) }, missing: ['r1'] });
            const card = within(screen.getByRole('listitem'));

            expect(card.getByText('This recipe is no longer available.')).not.toBeNull();
            expect(card.queryByRole('button', { name: /Continue/ })).toBeNull();
            expect(card.queryByRole('button', { name: /More actions/ })).toBeNull();

            await press(card.getByRole('button', { name: 'End session' }));

            expect(cards()).toHaveLength(0);
            expect(focusAfterSection).toHaveBeenCalledTimes(1);
            expect(kept.getSnapshot()).toMatchObject({ doc: { entries: {} } });
        });

        it('says once that it is offline, and still offers the way back in', async () => {
            onlineManager.setOnline(false);
            await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) } });

            expect(screen.getAllByText(/offline/i)).toHaveLength(1);
            expect(screen.getAllByRole('button', { name: 'Continue cooking this recipe' })).toHaveLength(2);
        });

        it('draws six cards and then all of them', async () => {
            const entries = Object.fromEntries(
                Array.from({ length: 8 }, (_unused, at) => [`r${String(at)}`, touched((at + 1) * MINUTE)]),
            );
            await mount({ entries });
            const showAll = screen.getByRole('button', { name: 'Show all 8 cooking sessions' });

            expect(screen.getAllByRole('button', { name: /^Continue cooking/ })).toHaveLength(6);
            await press(showAll);

            expect(screen.getAllByRole('button', { name: /^Continue cooking/ })).toHaveLength(8);
            expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
        });

        it('announces a dish that ended somewhere else, once', async () => {
            const { kept } = await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) } });

            await settle(() => {
                void kept.dispatch({ type: 'endSession', recipeId: 'r2' });
            });
            await advance();

            expect(screen.getByText('Your Dish r2 session ended.')).not.toBeNull();
            expect(cards()).toHaveLength(1);
        });

        it('moves the focus to the next card on End, and brings the card back with Undo', async () => {
            const { focusAfterSection } = await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) } });

            openMenu(screen.getByRole('button', { name: 'More actions for Dish r1' }));
            await advance();
            await press(screen.getByRole('menuitem', { name: 'End this session' }));

            expect(cards()).toHaveLength(1);
            expect(screen.queryByText(/session ended\./)).toBeNull();
            expectFocusOn(screen.getByRole('button', { name: 'More actions for Dish r2' }));
            expect(focusAfterSection).not.toHaveBeenCalled();

            await press(screen.getByRole('button', { name: 'Undo' }));

            expect(cards()).toHaveLength(2);
            expectFocusOn(screen.getByRole('button', { name: 'More actions for Dish r1' }));
        });
    });
}
