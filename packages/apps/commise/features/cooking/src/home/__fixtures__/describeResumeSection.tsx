/**
 * @module The cases of Home's section of open dishes, run by the web and the native suite over the real kept store, the
 * real snackbar host of the platform and a fake recipe service.
 */
import { makeCooking, makeTimer, rawKeptDocument, iso, T0 } from '@commise/features-recipes/testing/session';
import { KEPT_KEY_PREFIX } from '@commise/features-recipes/session';
import { SnackbarHost } from '@commise/ui/snackbar';
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { makeRecipeDetail } from '@kitchensink/recipe-core/testing';
import { NotFoundError, recipeQueries } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeKeptSession } from '../../__fixtures__/makeKeptSession.js';
import { settle } from '../../__fixtures__/settleKept.js';
import { AlarmSoundContext, NULL_ALARM_SOUND } from '../../timer/alarmSound.js';
import { ResumeOfflineContext } from '../resumeOfflineContext.js';
import { ResumeSection } from '../ResumeSection.js';
import { ResumeShownContext } from '../resumeShownContext.js';

/** A read that never answers. */
const unanswered = (): Promise<never> => new Promise<never>(() => {});

const MINUTE = 60_000;

/** What differs between the platforms. */
export interface ResumePlatform {
    readonly name: string;
    /** Native's brings the theme. */
    readonly render: (ui: ReactElement) => { readonly rerender: (ui: ReactElement) => void };
    /** A native link has no address to be a link by on web, where the name is a button. */
    readonly nameRole: 'button' | 'link';
    readonly openMenu: (trigger: HTMLElement) => void;
    /** Web moves the keyboard's focus; native moves the screen reader's cursor. */
    readonly expectFocusOn: (element: HTMLElement) => void;
    /** Web draws every form of a label and hides all but one, so its full words can be asked for in the tree. */
    readonly drawsEveryForm: boolean;
}

export function describeResumeSection({
    name,
    render,
    nameRole,
    openMenu,
    expectFocusOn,
    drawsEveryForm,
}: ResumePlatform): void {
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
        /** A recipe the cache still holds from an earlier read. */
        readonly cached?: string;
        /** What every recipe's one step says. */
        readonly step?: string;
        /** A recipe with no step to cook. */
        readonly stepless?: string;
        /** Recipes whose read fails. */
        readonly failing?: readonly string[];
        /** The device has no network, as the host says it. */
        readonly offline?: boolean;
    }

    async function mount({
        entries,
        timers = [],
        missing = [],
        cached,
        stepless,
        step,
        failing = [],
        offline = false,
    }: Setup) {
        const session = await makeKeptSession(
            new Map([[`${KEPT_KEY_PREFIX}user_1`, rawKeptDocument({ entries, timers: [...timers] })]]),
        );
        const client = createFakeRecipeServiceClient();
        const reads = vi.spyOn(client, 'getRecipeById').mockImplementation((id) => {
            if (missing.includes(id)) {
                return Promise.reject(new NotFoundError('gone'));
            }

            if (failing.includes(id)) {
                return Promise.reject(new Error('no answer'));
            }

            return Promise.resolve(
                makeRecipeDetail({
                    id,
                    title: `Dish ${id}`,
                    ...(step === undefined ? {} : { steps: [{ stepNumber: 1, instruction: step }] }),
                    ...(id === stepless ? { steps: [] } : {}),
                }),
            );
        });
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

        if (cached !== undefined) {
            queryClient.setQueryData(
                recipeQueries(client).detail(cached).queryKey,
                makeRecipeDetail({ id: cached, title: `Dish ${cached}` }),
                { updatedAt: 0 },
            );
        }

        const calls = { onContinue: vi.fn(), onOpenRecipe: vi.fn(), focusAfterSection: vi.fn() };
        const prime = vi.fn();
        const sound = { ...NULL_ALARM_SOUND, prime };

        const tree = (shown: boolean) => (
            <QueryClientProvider client={queryClient}>
                <RecipeServiceProvider client={client}>
                    <session.wrapper>
                        <AlarmSoundContext value={sound}>
                            <SnackbarHost>
                                <ResumeOfflineContext value={offline}>
                                    <ResumeShownContext value={shown}>
                                        <ResumeSection visit={0} viewer={{ id: 'usr_1', known: true }} {...calls} />
                                    </ResumeShownContext>
                                </ResumeOfflineContext>
                            </SnackbarHost>
                        </AlarmSoundContext>
                    </session.wrapper>
                </RecipeServiceProvider>
            </QueryClientProvider>
        );
        const view = render(tree(true));

        const setShown = async (shown: boolean) => {
            view.rerender(tree(shown));
            await advance();
        };

        await advance();

        /** Every recipe is read again, and no read answers any more. */
        const readAgain = async () => {
            reads.mockImplementation(unanswered);
            act(() => {
                void queryClient.refetchQueries();
            });
            await advance();
        };

        return { ...session, ...calls, prime, reads, setShown, readAgain };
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

            await press(card.getByRole('button', { name: /^End/ }));

            expect(cards()).toHaveLength(0);
            expect(focusAfterSection).toHaveBeenCalledTimes(1);
            expect(kept.getSnapshot()).toMatchObject({ doc: { entries: {} } });
        });

        it('says on an unavailable card that End takes its timer too', async () => {
            await mount({
                entries: { r1: touched(MINUTE) },
                timers: [makeTimer({ recipeId: 'r1', endsAt: iso(T0 + 43 * MINUTE), origin: { kind: 'added' } })],
                missing: ['r1'],
            });
            const card = within(screen.getByRole('listitem'));

            expect(card.getByRole('button', { name: /its timer/ })).not.toBeNull();
            expect(card.queryAllByText('End this session and its timer')).toHaveLength(drawsEveryForm ? 1 : 0);
            // The web draws every form; the jsdom window of the native lane has no width, so it picks the last one.
            expect(card.queryAllByText('End')).toHaveLength(1);
        });

        it('says once that it is offline, and still offers the way back in', async () => {
            onlineManager.setOnline(false);
            await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) }, offline: true });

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
            const { focusAfterSection, prime } = await mount({
                entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) },
            });

            openMenu(screen.getByRole('button', { name: 'More actions for Dish r1' }));
            await advance();
            await press(screen.getByRole('menuitem', { name: 'End this session' }));

            expect(cards()).toHaveLength(1);
            expect(screen.queryByText(/session ended\./)).toBeNull();
            expectFocusOn(screen.getByRole('button', { name: 'More actions for Dish r2' }));
            expect(focusAfterSection).not.toHaveBeenCalled();

            expect(prime).not.toHaveBeenCalled();

            await press(screen.getByRole('button', { name: 'Undo' }));

            // A browser lets only a press make the alarm sound ready.
            expect(prime).toHaveBeenCalledTimes(1);
            expect(cards()).toHaveLength(2);
            expectFocusOn(screen.getByRole('button', { name: 'More actions for Dish r1' }));
        });

        const eight = () =>
            Object.fromEntries(
                Array.from({ length: 8 }, (_unused, at) => [`r${String(at)}`, touched((at + 1) * MINUTE)]),
            );
        const menuOf = (id: string) => screen.getByRole('button', { name: `More actions for Dish ${id}` });

        const endDish = async (id: string) => {
            openMenu(menuOf(id));
            await advance();
            await press(screen.getByRole('menuitem', { name: 'End this session' }));
        };

        it('reads only the drawn recipes, and gives the focus to the first card Show all brought', async () => {
            const { reads } = await mount({ entries: eight() });

            expect(reads).toHaveBeenCalledTimes(6);
            await press(screen.getByRole('button', { name: 'Show all 8 cooking sessions' }));

            expect(reads).toHaveBeenCalledTimes(8);
            expectFocusOn(menuOf('r6'));
        });

        it('says nothing about a dish that ended while Home was not on the screen', async () => {
            const { kept, setShown } = await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) } });

            await setShown(false);
            await settle(() => {
                void kept.dispatch({ type: 'endSession', recipeId: 'r2' });
            });
            await advance();
            await setShown(true);

            expect(cards()).toHaveLength(1);
            expect(screen.queryByText(/session ended/)).toBeNull();
        });

        it('keeps an unavailable card while its recipe is read again', async () => {
            const { readAgain } = await mount({ entries: { r1: touched(MINUTE) }, missing: ['r1'] });

            await readAgain();

            expect(screen.getByText('This recipe is no longer available.')).not.toBeNull();
            expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull();
        });

        it('keeps the card of a read that failed while it is tried again', async () => {
            const { readAgain } = await mount({ entries: { r1: touched(MINUTE) }, failing: ['r1'] });
            const before = cards()[0]?.textContent;

            expect(before).toContain('A recipe you were cooking');
            await readAgain();

            expect(cards()[0]?.textContent).toBe(before);
        });

        it('keeps the focus on an unavailable card that Undo brings back before its read answers', async () => {
            const { reads } = await mount({ entries: { r1: touched(MINUTE) }, missing: ['r1'] });

            await press(screen.getByRole('button', { name: /^End/ }));
            reads.mockImplementation(unanswered);
            await press(screen.getByRole('button', { name: 'Undo' }));

            expect(screen.getByText('This recipe is no longer available.')).not.toBeNull();
            expectFocusOn(screen.getByRole('button', { name: /^End/ }));
        });

        it('brings back an unavailable card with Undo, with the focus on its End', async () => {
            await mount({ entries: { r1: touched(MINUTE) }, missing: ['r1'] });

            await press(screen.getByRole('button', { name: /^End/ }));
            await press(screen.getByRole('button', { name: 'Undo' }));

            expect(screen.getByText('This recipe is no longer available.')).not.toBeNull();
            expectFocusOn(screen.getByRole('button', { name: /^End/ }));
        });

        it('gives the focus to the End of an unavailable neighbour', async () => {
            await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) }, missing: ['r2'] });

            await endDish('r1');

            expect(cards()).toHaveLength(1);
            expectFocusOn(screen.getByRole('button', { name: /^End/ }));
        });

        it('gives the focus to the card before, on End of the last one', async () => {
            await mount({ entries: { r1: touched(MINUTE), r2: touched(2 * MINUTE) } });

            await endDish('r2');

            expect(cards()).toHaveLength(1);
            expectFocusOn(menuOf('r1'));
        });

        it('draws the unavailable card for a recipe the cache holds and the read no longer finds', async () => {
            await mount({ entries: { r1: touched(MINUTE) }, cached: 'r1', missing: ['r1'] });

            expect(screen.getByText('This recipe is no longer available.')).not.toBeNull();
            expect(screen.queryByText('Dish r1')).toBeNull();
        });

        it.each([
            ['a recipe that is gone', { missing: ['r1'] }],
            ['a recipe with no step', { stepless: 'r1' }],
        ])('writes nothing for %s', async (_case, setup) => {
            const { data } = await mount({ entries: { r1: touched(MINUTE) }, ...setup });

            expect(screen.getByText('This recipe is no longer available.')).not.toBeNull();
            expect(data.get(`${KEPT_KEY_PREFIX}user_1`)).toBe(
                rawKeptDocument({ entries: { r1: touched(MINUTE) }, timers: [] }),
            );
        });

        it('names the timer on its card after the line of the step that offered it', async () => {
            await mount({
                entries: { r1: touched(MINUTE) },
                step: 'Roast 20 min.',
                timers: [
                    makeTimer({
                        recipeId: 'r1',
                        stepIndex: 0,
                        stepDigest: stepDigestsOf([{ stepNumber: 1, instruction: 'Roast 20 min.' }])[0] ?? '',
                        origin: { kind: 'offer', lineIndex: 0 },
                    }),
                ],
            });

            expect(screen.getByText('Roast')).not.toBeNull();
        });
    });
}
