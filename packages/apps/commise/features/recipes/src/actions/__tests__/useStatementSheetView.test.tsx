/**
 * `useStatementSheetView`: the orchestrator's one step from "why the sheet is asked and what the cook did" to the plain
 * data the sheet draws (ADR-0095, ADR-0100). The leaf holds no mode, so every difference between the six purposes must show
 * up here: the body, the lock note under an answer, the words on the buttons and which failure sentence is said.
 */
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { initialSheet, type StatementSheetState, type StatementSurface } from '../sourceStatement.js';
import { useStatementSheetView } from '../useStatementSheetView.js';

const LOCK_NOTE = 'Once you confirm, this answer is locked.';

function view(
    surface: StatementSurface,
    over: {
        readonly state?: Partial<StatementSheetState>;
        readonly recipeConfirmed?: boolean;
        readonly failureText?: string;
    } = {},
) {
    const { state, recipeConfirmed, failureText } = over;
    const { result } = renderHook(() =>
        useStatementSheetView({
            surface,
            state: { ...initialSheet(), ...state },
            ...(recipeConfirmed === undefined ? {} : { recipeConfirmed }),
            ...(failureText === undefined ? {} : { failureText }),
        }),
    );

    return result.current;
}

const hintOf = (v: ReturnType<typeof view>, id: string) => v.options.find((option) => option.id === id)?.hint ?? '';

describe('useStatementSheetView', () => {
    it('the editor says why it asks above the answers; a row sheet that asks for a first answer has no body', () => {
        expect(view('editor').body).toBe(
            'Part of this recipe was pasted in. Before it goes public, tell us where it’s from.',
        );
        expect(view('firstAnswer').body).toBeUndefined();
    });

    it('a downgrade has a body of its own, which the editor’s is not', () => {
        const downgrade = view('downgrade');

        expect(downgrade.body).toBe(
            'If it came from a cookbook, magazine or paid website, say so here. It will be private to you, and you can’t change it back.',
        );
        expect(downgrade.confirmLabel).toBe('Confirm');
        expect(view('editor').confirmLabel).toBe('Publish');
        expect(view('editor').dismissLabel).toBe('Keep as draft');
    });

    it('the lock note follows what the recipe has confirmed, for a book answered on a first-answer sheet', () => {
        expect(hintOf(view('firstAnswer', { recipeConfirmed: true }), 'book')).toContain(LOCK_NOTE);
        expect(hintOf(view('firstAnswer', { recipeConfirmed: false }), 'book')).not.toContain(LOCK_NOTE);
        expect(hintOf(view('downgrade', { recipeConfirmed: false }), 'book')).toContain(LOCK_NOTE);
    });

    it('a failed change says the host’s sentence when it has one, and the general failure otherwise', () => {
        const failed = { status: 'failed', answer: 'authored' } as const;

        expect(view('firstAnswer', { state: failed, failureText: 'All 15 slots are used' }).errorText).toBe(
            'All 15 slots are used',
        );
        expect(view('firstAnswer', { state: failed }).errorText).toBe(
            'We couldn’t change who can see this recipe. Try again.',
        );
        expect(view('firstAnswer').errorText).toBeUndefined();
    });

    it('a field answer links its field to the action that types into it, and only a link switches autocorrect off', () => {
        expect(view('editor', { state: { answer: 'publicWeb' } }).field).toMatchObject({
            kind: 'link',
            autoCorrect: false,
        });
        const bookField = view('editor', { state: { answer: 'book' } }).field;

        expect(bookField).toBeDefined();
        expect(bookField).not.toHaveProperty('autoCorrect');
    });
});
