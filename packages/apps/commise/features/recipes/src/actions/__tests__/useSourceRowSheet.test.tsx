/**
 * `useSourceRowSheet`: the Source row's own sheet (ADR-0100). It holds which purpose is open, refuses a downgrade for a
 * cook with every slot used before anything is sent (AE19), says a downgrade once, and hands focus back once the sheet has
 * left. The recipe editor's surface only wires it, so these cases are what kill a hook that sends a refused downgrade.
 */
import { RecipeVisibility } from '@kitchensink/recipe-core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { PrivateChoice } from '../usePrivateChoice.js';
import type { SlotStanding } from '../recipePrivateGate.js';
import type { StatementWrite } from '../sourceStatement.js';
import { useSourceRowSheet } from '../useSourceRowSheet.js';

const FULL: SlotStanding = { kind: 'full', used: 15, limit: 15 };
const OPEN: SlotStanding = { kind: 'open', used: 3, limit: 15, left: 12 };

function fieldOf(standing: SlotStanding, heldVisibility: RecipeVisibility): PrivateChoice['field'] {
    return {
        facts: { rule: 'slots', standing, state: 'upsell' },
        heldVisibility,
        privateRefusal: undefined,
    };
}

function mount(standing: SlotStanding, heldVisibility: RecipeVisibility = RecipeVisibility.PUBLIC) {
    const answerRowStatement = vi.fn<(write: StatementWrite, sheet: 'firstAnswer' | 'change' | 'downgrade') => void>();
    const view = renderHook(() =>
        useSourceRowSheet({
            locale: 'en',
            recipeConfirmed: true,
            privateField: fieldOf(standing, heldVisibility),
            answerRowStatement,
            announceTemplate: 'Now from {answer}',
            slotsFullTemplate: 'All {total} slots used',
        }),
    );

    return { ...view, answerRowStatement };
}

function answerWithBook(result: ReturnType<typeof mount>['result']): void {
    act(() => {
        result.current.binding.dispatch({ type: 'choose', answer: 'book' });
    });
    act(() => {
        result.current.binding.dispatch({ type: 'bookTitle', text: 'Joy of Cooking' });
    });
    act(() => {
        result.current.binding.confirm();
    });
}

describe('useSourceRowSheet', () => {
    it('is closed until asked, and asking opens the sheet for that purpose with a clean answer', () => {
        const { result } = mount(OPEN);

        expect(result.current.open).toBe(false);

        act(() => {
            result.current.ask('change');
        });

        expect(result.current.open).toBe(true);
        expect(result.current.view.body).toBeUndefined();

        act(() => {
            result.current.ask('downgrade');
        });

        expect(result.current.view.body).toEqual(expect.any(String));
    });

    it('refuses a downgrade for a cook with every slot used: nothing is sent, the sheet fails and stays open', () => {
        const { result, answerRowStatement } = mount(FULL);

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(answerRowStatement).not.toHaveBeenCalled();
        expect(result.current.binding.state.status).toBe('failed');
        expect(result.current.open).toBe(true);
        expect(result.current.announcement).toBeUndefined();
    });

    it('says the refusal in the sheet with the cook’s limit, and says nothing while the slots are not full', () => {
        const full = mount(FULL);
        const open = mount(OPEN);

        for (const { result } of [full, open]) {
            act(() => {
                result.current.ask('downgrade');
            });
            answerWithBook(result);
        }

        expect(full.result.current.view.errorText).toBe('All 15 slots used');
        expect(open.result.current.view.errorText).toBeUndefined();
    });

    it('a failed sheet says the general failure unless every slot is used, and then the slots sentence', () => {
        const full = mount(FULL);
        const open = mount(OPEN);

        for (const { result } of [full, open]) {
            act(() => {
                result.current.ask('downgrade');
            });
            act(() => {
                result.current.binding.dispatch({ type: 'failed' });
            });
        }

        expect(full.result.current.view.errorText).toBe('All 15 slots used');
        expect(open.result.current.view.errorText).toBe('We couldn’t change who can see this recipe. Try again.');
    });

    it('downgrades a recipe that is already private even with every slot used', () => {
        const { result, answerRowStatement } = mount(FULL, RecipeVisibility.PRIVATE);

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(answerRowStatement).toHaveBeenCalledOnce();
        expect(answerRowStatement.mock.calls[0]?.[1]).toBe('downgrade');
        expect(result.current.open).toBe(false);
    });

    it('sends a downgrade while a slot is free, closes, and says it once with a counting occurrence', () => {
        const { result, answerRowStatement } = mount(OPEN);

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(answerRowStatement).toHaveBeenCalledOnce();
        expect(result.current.open).toBe(false);
        expect(result.current.announcement).toEqual({ text: 'Now from Joy of Cooking', n: 1 });

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(result.current.announcement?.n).toBe(2);
    });

    it('⛔ a second Confirm while the sheet is leaving sends nothing again', () => {
        const { result, answerRowStatement } = mount(OPEN);

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(answerRowStatement).toHaveBeenCalledOnce();

        // The closing sheet still holds its Confirm (its words are kept while it leaves): pressing it again is no new answer.
        act(() => {
            result.current.binding.confirm();
        });

        expect(answerRowStatement).toHaveBeenCalledOnce();
        expect(result.current.announcement?.n).toBe(1);
    });

    it('sends a first answer with every slot used, and says nothing of a downgrade', () => {
        const { result, answerRowStatement } = mount(FULL);

        act(() => {
            result.current.ask('firstAnswer');
        });
        answerWithBook(result);

        expect(answerRowStatement).toHaveBeenCalledOnce();
        expect(answerRowStatement.mock.calls[0]?.[1]).toBe('firstAnswer');
        expect(result.current.announcement).toBeUndefined();
    });

    it('keeps the focus signal at rest until the sheet has left, then raises it to the downgrade it announced', () => {
        const { result } = mount(OPEN);

        act(() => {
            result.current.ask('downgrade');
        });
        answerWithBook(result);

        expect(result.current.focusSignal).toBe(0);

        act(() => {
            result.current.dismissed();
        });

        expect(result.current.focusSignal).toBe(1);
    });

    it('leaves the focus signal alone when the sheet left without a downgrade', () => {
        const { result } = mount(OPEN);

        act(() => {
            result.current.ask('change');
        });
        act(() => {
            result.current.dismiss();
        });
        act(() => {
            result.current.dismissed();
        });

        expect(result.current.open).toBe(false);
        expect(result.current.focusSignal).toBe(0);
    });

    it('dismissing clears what the cook had chosen', () => {
        const { result } = mount(OPEN);

        act(() => {
            result.current.ask('change');
        });
        act(() => {
            result.current.binding.dispatch({ type: 'choose', answer: 'book' });
        });
        act(() => {
            result.current.dismiss();
        });

        expect(result.current.binding.state.answer).toBeUndefined();
    });

    it('keeps the closed sheet’s words while it leaves, so they do not change under its own animation', () => {
        const { result } = mount(OPEN);

        act(() => {
            result.current.ask('downgrade');
        });
        const downgradeBody = result.current.view.body;
        answerWithBook(result);

        expect(result.current.open).toBe(false);
        expect(result.current.view.body).toBe(downgradeBody);
        expect(downgradeBody).toEqual(expect.any(String));
    });
});
