// @vitest-environment jsdom
/**
 * The flow over every attempt of one cook: the lock of the recipe choice, what each new try sends, which failure is
 * said, and what a dialog that is opened again knows. Each row runs the real sequence on a real client; a step ends
 * when the row says so.
 */
import { RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ErasureSteps, RecipeErasureInput } from '../../erasureSequence.js';
import { accountDangerMessages } from '../messages.js';
import { useAccountEraseFlow, type EraseFlowRecipes } from '../useAccountEraseFlow.js';

const PHRASE = 'ERASE MY DATA';
const { erase } = accountDangerMessages.en;

const owned = (id: string) => ({
    id,
    title: `Recipe ${id}`,
    visibility: RecipeVisibility.PRIVATE,
    status: RecipeStatus.PUBLISHED,
    holdsPrivateFood: false,
});
const whole: EraseFlowRecipes = { state: 'complete', recipes: [owned('X'), owned('Y')] };

type Outcome = 'ok' | 'gone' | 'fail';
type Step = 'recipes' | 'account' | 'exit';

/** The answer that says the recipes are already erased. */
const GONE = new Error('already erased');

/** One cook on one client: steps that wait for the row, what each try sent, and dialogs to open over them. */
function makeCook() {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const wrapper = ({ children }: { readonly children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children);
    const sent: RecipeErasureInput[] = [];
    const held = new Map<Step, (outcome: Outcome) => void>();
    const gate = (step: Step): Promise<void> =>
        new Promise((resolve, reject) => {
            held.set(step, (outcome) => {
                if (outcome === 'ok') {
                    resolve();
                } else {
                    reject(outcome === 'gone' ? GONE : new Error('down'));
                }
            });
        });
    const steps: ErasureSteps = {
        eraseRecipes: (input) => {
            sent.push(input);

            return gate('recipes');
        },
        eraseAccount: () => gate('account'),
        leave: () => gate('exit'),
        recipesAlreadyErased: (error) => error === GONE,
    };
    const wait = (ms: number) =>
        act(async () => {
            await vi.advanceTimersByTimeAsync(ms);
        });
    const flush = () => wait(0);

    const open = (read: EraseFlowRecipes = whole, who = 'user_A') => {
        const onCancel = vi.fn();
        const view = renderHook(({ recipes }) => useAccountEraseFlow({ cook: who, recipes, steps, onCancel }), {
            wrapper,
            initialProps: { recipes: read },
        });
        const flow = () => view.result.current;

        return {
            flow,
            onCancel,
            unmount: view.unmount,
            read: (recipes: EraseFlowRecipes) => {
                view.rerender({ recipes });
            },
            tick: (id: string) => {
                act(() => {
                    flow().choice.onToggleRecipe(id);
                });
            },
            /** Type the phrase and press Erase. */
            press: async () => {
                act(() => {
                    flow().onPhraseChange(PHRASE);
                });
                act(() => {
                    flow().confirm.onPress();
                });
                await flush();
            },
        };
    };

    const settle = async (step: Step, outcome: Outcome): Promise<void> => {
        const end = held.get(step);

        if (end === undefined) {
            throw new Error(`the ${step} step was not started`);
        }

        held.delete(step);
        end(outcome);
        await flush();
    };

    const failAtAccount = async (): Promise<void> => {
        await settle('recipes', 'ok');
        await settle('account', 'fail');
    };

    return { open, settle, failAtAccount, sent, flush, wait };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    onlineManager.setOnline(true);
    vi.useRealTimers();
});

describe('useAccountEraseFlow — the lock from the press', () => {
    it('locks the choice while the first try runs and keeps what was on the screen', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();

        dialog.tick('Y');
        dialog.read({ state: 'failed' });

        expect(dialog.flow().choice.disabled).toBe(true);
        expect(dialog.flow().choice.lockedLine).toBeNull();
        expect(dialog.flow().choice.selectedRecipeIds).toEqual(['X']);
        expect(dialog.flow().choice.election.state).toBe('complete');
        expect(dialog.flow().confirm).toMatchObject({ disabled: true, busy: true });

        // The tick on Y above was refused: the recipe step fails, the choice opens, and Y is not in it.
        await cook.settle('recipes', 'fail');

        expect(dialog.flow().choice.selectedRecipeIds).toEqual(['X']);
    });

    it('says why once the recipe step was accepted and a later step failed, and can still be left', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();

        await cook.failAtAccount();

        expect(dialog.flow().choice).toMatchObject({
            disabled: true,
            lockedLine: erase.donateLocked,
            selectedRecipeIds: ['X'],
        });
        expect(dialog.flow().errorLine).toBe(erase.errorUnfinished);
        expect(dialog.flow().alert).toEqual({ line: erase.errorUnfinished, occurrence: 1 });
        expect(dialog.flow().announcement).toBe(erase.donateLocked);
        expect(dialog.flow().confirm).toMatchObject({ disabled: false, busy: false });
        expect(dialog.flow().cancel.disabled).toBe(false);
    });

    it('leaves the choice open when the recipe step itself failed', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();

        await cook.settle('recipes', 'fail');
        dialog.tick('Y');

        expect(dialog.flow().choice).toMatchObject({
            disabled: false,
            lockedLine: null,
            selectedRecipeIds: ['X', 'Y'],
        });
        expect(dialog.flow().errorLine).toBe(erase.error);
    });

    it('sends the accepted ids again on every new try, whatever the list says, and says each failure', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();
        await cook.failAtAccount();

        dialog.read({ state: 'complete', recipes: [owned('Y')] });
        await dialog.press();
        await cook.settle('recipes', 'gone');
        await cook.settle('account', 'fail');

        expect(cook.sent.map((input) => input.publishRecipeIds)).toEqual([['X'], ['X']]);
        expect(dialog.flow().alert).toEqual({ line: erase.errorUnfinished, occurrence: 2 });
    });

    it('locks no line over a list that failed to load, and sends no ids', async () => {
        const cook = makeCook();
        const dialog = cook.open({ state: 'failed' });
        await dialog.press();
        await cook.failAtAccount();

        expect(dialog.flow().choice.lockedLine).toBeNull();
        expect(dialog.flow().announcement).toBe('');
        expect(cook.sent[0]?.publishRecipeIds).toEqual([]);
    });
});

describe('useAccountEraseFlow — the warning after a choice was sent', () => {
    it('says nothing of a new read that failed, during the first try and after the accepted step', async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();

        const again = cook.open({ state: 'failed' });
        act(() => {
            again.flow().onPhraseChange(PHRASE);
        });
        expect(again.flow().waitLine).toBeUndefined();

        await cook.failAtAccount();

        expect(again.flow().waitLine).toBeUndefined();
    });
});

describe('useAccountEraseFlow — one cook on a shared client', () => {
    it("opens another cook's dialog unlocked and with no tick", async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();
        await cook.failAtAccount();
        first.unmount();

        const other = cook.open(whole, 'user_B');

        expect(other.flow().choice).toMatchObject({ disabled: false, lockedLine: null, selectedRecipeIds: [] });
    });
});

describe('useAccountEraseFlow — the list loads again after an accepted try', () => {
    it('does not wait for it, and sends the accepted ids', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();
        await cook.failAtAccount();

        dialog.read({ state: 'loading', loaded: 0 });

        expect(dialog.flow().confirm.disabled).toBe(false);
        expect(dialog.flow().waitLine).toBeUndefined();

        await dialog.press();

        expect(cook.sent.at(-1)?.publishRecipeIds).toEqual(['X']);
    });
});

describe('useAccountEraseFlow — a dialog that is opened again', () => {
    it('knows the running try, and speaks a failure that happens while it is open, but no earlier one', async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();
        first.unmount();

        const again = cook.open({ state: 'loading', loaded: 0 });

        expect(again.flow().choice).toMatchObject({ disabled: true, selectedRecipeIds: ['X'] });
        expect(again.flow().confirm.busy).toBe(true);

        await cook.failAtAccount();

        expect(again.flow().errorLine).toBe(erase.errorUnfinished);
        expect(again.flow().alert).toEqual({ line: erase.errorUnfinished, occurrence: 1 });

        again.unmount();
        const third = cook.open();

        expect(third.flow().errorLine).toBe(erase.errorUnfinished);
        expect(third.flow().alert).toEqual({ line: '', occurrence: 0 });
        expect(third.flow().announcement).toBe('');
        expect(cook.sent).toHaveLength(1);
    });

    it('sends nothing for a press while the earlier try runs, and can be left', async () => {
        const cook = makeCook();
        const first = cook.open();
        await first.press();
        first.unmount();

        const again = cook.open();
        await again.press();
        act(() => {
            again.flow().cancel.onPress();
        });

        expect(cook.sent).toHaveLength(1);
        expect(again.onCancel).toHaveBeenCalledOnce();
    });

    it('says no error line of a failed sign-out, which the page says', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        await dialog.press();
        await cook.settle('recipes', 'ok');
        await cook.settle('account', 'ok');
        await cook.settle('exit', 'fail');

        expect(dialog.flow().errorLine).toBeUndefined();
        expect(dialog.flow().alert.line).toBe('');
        expect(dialog.flow().choice.disabled).toBe(true);

        // Ever: also after a later try fails.
        await dialog.press();
        await cook.failAtAccount();

        expect(dialog.flow().errorLine).toBeUndefined();
        expect(dialog.flow().alert.line).toBe('');
    });
});

describe('useAccountEraseFlow — opened again after a failed first try', () => {
    it('says nothing of the earlier failure, seen or heard, and holds no tick', async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();
        await cook.settle('recipes', 'fail');
        first.unmount();

        const again = cook.open();

        expect(again.flow().errorLine).toBeUndefined();
        expect(again.flow().alert).toEqual({ line: '', occurrence: 0 });
        expect(again.flow().choice).toMatchObject({ disabled: false, selectedRecipeIds: [] });
    });
});

describe('useAccountEraseFlow — a press after a wait', () => {
    it('drops "recipes ready", so the sentence that follows is queued behind the failure', async () => {
        const cook = makeCook();
        const dialog = cook.open({ state: 'loading', loaded: 0 });
        act(() => {
            dialog.flow().onPhraseChange(PHRASE);
        });
        dialog.read(whole);
        expect(dialog.flow().announcement).toBe(erase.recipesReady);

        await dialog.press();

        expect(dialog.flow().announcement).toBe('');
    });
});

describe('useAccountEraseFlow — while a new try runs', () => {
    it.each(['recipes', 'account'] as const)(
        'holds no error line after a try that failed at the %s step',
        async (step) => {
            const cook = makeCook();
            const dialog = cook.open();
            await dialog.press();

            if (step === 'account') {
                await cook.settle('recipes', 'ok');
            }

            await cook.settle(step, 'fail');
            await dialog.press();

            expect(dialog.flow().errorLine).toBeUndefined();
            expect(dialog.flow().alert.line).toBe('');
        },
    );

    it('keeps the ticks of a dialog opened during a first try that then fails at the recipe step', async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();
        first.unmount();
        const again = cook.open();

        await cook.settle('recipes', 'fail');

        expect(again.flow().choice).toMatchObject({ disabled: false, selectedRecipeIds: ['X'] });
        await again.press();
        expect(cook.sent.at(-1)?.publishRecipeIds).toEqual(['X']);
    });
});

describe('useAccountEraseFlow — the presses', () => {
    it('stays busy after a success, and a further press sends nothing', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        await dialog.press();
        await cook.settle('recipes', 'ok');
        await cook.settle('account', 'ok');
        await cook.settle('exit', 'ok');
        await dialog.press();

        expect(dialog.flow().confirm.busy).toBe(true);
        expect(cook.sent).toHaveLength(1);
    });

    it('sends once for two presses before the first one is drawn', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        act(() => {
            dialog.flow().onPhraseChange(PHRASE);
        });
        const press = dialog.flow().confirm.onPress;

        act(() => {
            press();
            press();
        });
        await cook.flush();

        expect(cook.sent).toHaveLength(1);
    });

    it('can be left while a try that was paused waits, and sends no second one', async () => {
        const cook = makeCook();
        onlineManager.setOnline(false);
        const first = cook.open();
        await first.press();
        first.unmount();

        const again = cook.open();
        await again.press();

        expect(again.flow().cancel.disabled).toBe(false);
        expect(cook.sent).toEqual([]);

        act(() => {
            onlineManager.setOnline(true);
        });
        await cook.flush();

        expect(cook.sent).toHaveLength(1);
    });

    it('refuses Cancel while its own try runs', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        await dialog.press();

        act(() => {
            dialog.flow().cancel.onPress();
        });

        expect(dialog.flow().cancel.disabled).toBe(true);
        expect(dialog.onCancel).not.toHaveBeenCalled();
    });

    it('is still locked in an open dialog when a much later try fails at the recipe step', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        dialog.tick('X');
        await dialog.press();
        await cook.failAtAccount();
        await dialog.press();
        await cook.failAtAccount();
        await cook.wait(6 * 60_000);

        await dialog.press();
        await cook.settle('recipes', 'fail');
        // The dialog watches only its newest try, so this is when the cache would drop the accepted ones.
        await cook.wait(6 * 60_000);

        expect(dialog.flow().choice).toMatchObject({ disabled: true, selectedRecipeIds: ['X'] });
        expect(dialog.flow().errorLine).toBe(erase.errorUnfinished);
    });

    it('is still locked after more time than the cache keeps an unused mutation, twice', async () => {
        const cook = makeCook();
        const first = cook.open();
        first.tick('X');
        await first.press();
        await cook.failAtAccount();
        first.unmount();

        for (let round = 0; round < 2; round += 1) {
            await cook.wait(6 * 60_000);
            const again = cook.open();

            expect(again.flow().choice).toMatchObject({ disabled: true, selectedRecipeIds: ['X'] });
            again.unmount();
        }

        await cook.open().press();

        // A dialog that was opened again has no ticks of its own: the ids come from the accepted press.
        expect(cook.sent.map((input) => input.publishRecipeIds)).toEqual([['X'], ['X']]);
    });
});

describe('useAccountEraseFlow — a new try that is held', () => {
    it('keeps Erase busy and off and refuses Cancel while it runs', async () => {
        const cook = makeCook();
        const dialog = cook.open();
        await dialog.press();
        await cook.failAtAccount();

        await dialog.press();
        act(() => {
            dialog.flow().cancel.onPress();
        });

        expect(dialog.flow().confirm).toMatchObject({ busy: true, disabled: true });
        expect(dialog.flow().cancel.disabled).toBe(true);
        expect(dialog.onCancel).not.toHaveBeenCalled();
    });

    it('says no locked sentence over an empty list', async () => {
        const cook = makeCook();
        const dialog = cook.open({ state: 'complete', recipes: [] });
        await dialog.press();
        await cook.failAtAccount();

        expect(dialog.flow().choice.lockedLine).toBeNull();
    });
});
