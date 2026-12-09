/**
 * Component tests for the native `SourceStatementSheet` (ADR-0095), rendered through react-native-web: the same states and
 * words as the web leaf, from the same view model. Choosing, answered (each answer), the revealed field, the field error,
 * busy, error, and every dismiss route.
 *
 * The rows a mutant must not survive: the confirm is refused until an answer is chosen; the editor offers six answers and
 * the recipe page four; the field and its error are the answer's own; busy disables the list and ignores the platform back
 * route; the effect line is always drawn in the footer.
 */
import { reportResize, resizeObserver as observer } from '@commise/ui/testing/resize-observer';
import { act, cleanup, screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { initialSheet, type StatementSheetState, type StatementSurface } from '../sourceStatement.js';
import { SourceStatementSheet } from '../SourceStatementSheet.native.js';
import type { SourceStatementSheetProps } from '../sourceStatementSheetProps.js';
import { useStatementSheetView, type UseStatementSheetViewOptions } from '../useStatementSheetView.js';
import { pressFrameOf, render, renderWithTamagui, resolvedStyle } from '@commise/ui/testing/tamagui';

afterEach(cleanup);

/** The host: it owns why the sheet is asked, so it builds the view; the leaf draws plain data. */
function Asked({
    surface,
    state,
    recipeConfirmed = false,
    failureText,
    ...rest
}: Omit<UseStatementSheetViewOptions, 'recipeConfirmed'> & {
    readonly recipeConfirmed?: boolean;
} & Omit<SourceStatementSheetProps, 'view'>) {
    const view = useStatementSheetView({
        surface,
        state,
        recipeConfirmed,
        ...(failureText === undefined ? {} : { failureText }),
    });

    return <SourceStatementSheet view={view} {...rest} />;
}

function renderSheet(
    over: { readonly surface?: StatementSurface; readonly state?: Partial<StatementSheetState> } = {},
) {
    const handlers = { dispatch: vi.fn(), onConfirm: vi.fn(), onDismiss: vi.fn() };

    render(
        <Asked open surface={over.surface ?? 'editor'} state={{ ...initialSheet(), ...over.state }} {...handlers} />,
    );

    return handlers;
}

describe('SourceStatementSheet (native) — choosing', () => {
    it('a row sheet draws no empty text line where a body would be', () => {
        renderSheet({ surface: 'firstAnswer' });

        const sheet = screen.getByRole('heading', { name: 'Where is this recipe from?' }).closest('[role="dialog"]');
        const texts = [...(sheet?.querySelectorAll('[name="CommiseText"]') ?? [])];

        expect(texts.length).toBeGreaterThan(0);
        expect(texts.filter((text) => text.textContent === '')).toEqual([]);
    });

    it('is a dialog titled "Where is this recipe from?" with the body and the effect line drawn', () => {
        renderSheet();

        expect(
            screen.getByRole('heading', { name: 'Where is this recipe from?' }).closest('[role="dialog"]'),
        ).toBeTruthy();
        expect(
            screen.getByText('Part of this recipe was pasted in. Before it goes public, tell us where it’s from.'),
        ).toBeTruthy();
        expect(
            screen.getByText('If your answer isn’t true, we can remove the recipe and limit your account.'),
        ).toBeTruthy();
    });

    it('renders nothing while closed', () => {
        render(
            <Asked
                open={false}
                surface="editor"
                state={initialSheet()}
                dispatch={vi.fn()}
                onConfirm={vi.fn()}
                onDismiss={vi.fn()}
            />,
        );

        expect(screen.queryByRole('heading', { name: 'Where is this recipe from?' })).toBeNull();
    });

    it('offers six answers on the editor, in order, none checked, in a radio group named by the title', () => {
        renderSheet();

        const group = screen.getByRole('radiogroup', { name: 'Where is this recipe from?' });
        const radios = within(group).getAllByRole('radio');

        expect(radios.map((radio) => radio.textContent)).toEqual([
            expect.stringContaining('I wrote this'),
            expect.stringContaining('From a web page'),
            expect.stringContaining('From a paid website'),
            expect.stringContaining('From a cookbook or magazine'),
            expect.stringContaining('From another person'),
            expect.stringContaining('Publish privately'),
        ]);
        expect(radios.some((radio) => radio.getAttribute('aria-checked') === 'true')).toBe(false);
    });

    it('offers five answers on the recipe page, with no way to publish privately', () => {
        renderSheet({ surface: 'recipePage' });

        expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual([
            expect.stringContaining('I wrote this'),
            expect.stringContaining('From a web page'),
            expect.stringContaining('From a paid website'),
            expect.stringContaining('From a cookbook or magazine'),
            expect.stringContaining('From another person'),
        ]);
        expect(screen.queryByRole('radio', { name: 'Publish privately' })).toBeNull();
    });

    it('draws the confirm as refused until an answer is chosen, and a press does nothing', () => {
        const { onConfirm } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('names the editor’s buttons Keep as draft and Publish, and the recipe page’s Cancel and Make public', () => {
        renderSheet();
        expect(screen.getByRole('button', { name: 'Keep as draft' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();

        cleanup();
        renderSheet({ surface: 'recipePage' });
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Make public' })).toBeTruthy();
    });

    it('reports a picked answer', () => {
        const { dispatch } = renderSheet();

        fireEvent.click(screen.getByRole('radio', { name: 'From a web page' }));

        expect(dispatch).toHaveBeenCalledWith({ type: 'choose', answer: 'publicWeb' });
    });
});

describe('SourceStatementSheet (native) — answered', () => {
    it.each([
        ['authored', 'I wrote this'],
        ['publicWeb', 'From a web page'],
        ['paidSite', 'From a paid website'],
        ['book', 'From a cookbook or magazine'],
        ['fromPerson', 'From another person'],
        ['publishPrivately', 'Publish privately'],
    ] as const)('checks %s, and confirming reports it', (answer, name) => {
        const { onConfirm } = renderSheet({
            state: { answer, link: 'https://example.com/r', bookTitle: 'Joy', paidSite: 'Sam' },
        });

        expect(screen.getByRole('radio', { name }).getAttribute('aria-checked')).toBe('true');
        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('reveals the link field for a web page, and the title field for a cookbook, and none otherwise', () => {
        renderSheet({ state: { answer: 'publicWeb' } });
        expect(screen.getByLabelText('Link to the page')).toBeTruthy();
        expect(screen.queryByLabelText('Book or magazine title')).toBeNull();

        cleanup();
        renderSheet({ state: { answer: 'book' } });
        expect(screen.getByLabelText('Book or magazine title')).toBeTruthy();
        expect(screen.queryByLabelText('Link to the page')).toBeNull();

        cleanup();
        renderSheet({ state: { answer: 'authored' } });
        expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('reports what is typed in the revealed field', () => {
        const { dispatch } = renderSheet({ state: { answer: 'book' } });

        fireEvent.change(screen.getByLabelText('Book or magazine title'), { target: { value: 'J' } });

        expect(dispatch).toHaveBeenCalledWith({ type: 'bookTitle', text: 'J' });
    });
});

describe('SourceStatementSheet (native) — field error', () => {
    it('shows the book title error under the field', () => {
        renderSheet({ state: { answer: 'book', attempted: true } });

        expect(screen.getByText('Add the book or magazine title.')).toBeTruthy();
        expect(screen.getByLabelText('Book or magazine title')).toBeTruthy();
    });

    it('shows no error before Confirm was pressed', () => {
        renderSheet({ state: { answer: 'book' } });

        expect(screen.queryByText('Add the book or magazine title.')).toBeNull();
    });

    it('says why a link cannot be used', () => {
        renderSheet({ state: { answer: 'publicWeb', attempted: true, link: 'soup' } });

        expect(
            screen.getByText('That isn’t a web link. Paste the page address, like https://example.com/recipe.'),
        ).toBeTruthy();
    });
});

describe('SourceStatementSheet (native) — busy and error', () => {
    it('busy: the list is disabled and the platform back route does not dismiss it', () => {
        const { onDismiss } = renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'busy' } });

        expect(screen.getAllByRole('radio').every((radio) => radio.getAttribute('aria-disabled') === 'true')).toBe(
            true,
        );
        fireEvent.keyUp(document, { key: 'Escape' });
        expect(onDismiss).not.toHaveBeenCalled();
    });

    // The designer's approval fixes: the sheet itself says it is busy, so a screen reader hears that the whole question is waiting.
    it('busy: the sheet is busy to a screen reader, and it is not while the cook is answering', () => {
        renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'busy' } });
        // The window's own dialog wraps the sheet's, so the sheet's is the nearest one around its title.
        const sheet = (): HTMLElement | null =>
            screen.getByRole('heading', { name: 'Where is this recipe from?' }).closest('[role="dialog"]');

        expect(sheet()?.getAttribute('aria-busy')).toBe('true');

        cleanup();
        renderSheet({ surface: 'recipePage', state: { answer: 'authored' } });
        expect(sheet()?.getAttribute('aria-busy')).not.toBe('true');
    });

    it('error: an alert in the sheet, and the confirm retries', () => {
        const { onConfirm } = renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'failed' } });

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t change who can see this recipe. Try again.');
        fireEvent.click(screen.getByRole('button', { name: 'Make public' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });
});

describe('SourceStatementSheet (native) — dismiss', () => {
    it('Keep as draft dismisses, and sends nothing', () => {
        const { onConfirm, onDismiss } = renderSheet();

        fireEvent.click(screen.getByRole('button', { name: 'Keep as draft' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('the platform back route and the Close control dismiss as one route', () => {
        const { onDismiss } = renderSheet();

        fireEvent.keyUp(document, { key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onDismiss).toHaveBeenCalledTimes(2);
    });

    it('Cancel dismisses on the recipe page', () => {
        const { onDismiss } = renderSheet({ surface: 'recipePage' });

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
    });
});

// On a phone the keyboard and the pinned footer leave the field's last line at the foot of a short scroll region, so a message
// BELOW the field was not on screen (Android Maestro: "Add the book or magazine title." was not visible). The sheet has no
// field reveal host to carry the message with the field, so the message is said between the label and the field.
describe('SourceStatementSheet (native) — the field message is said above the field', () => {
    it.each([
        ['book', 'Book or magazine title', 'Add the book or magazine title.'],
        [
            'publicWeb',
            'Link to the page',
            'That isn’t a web link. Paste the page address, like https://example.com/recipe.',
        ],
    ] as const)(
        'says the %s field error before the field, where the keyboard cannot hide it',
        (answer, label, message) => {
            renderSheet({ state: { answer, attempted: true } });

            const error = screen.getByText(message);
            const field = screen.getByLabelText(label);

            expect(error.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        },
    );
});

// A screen reader says a field error as it appears (review item 11): the house `Input` carries it as the field's hint, which is read
// on reaching the field, and the sheet's own message above the field is an assertive live region, which is what Android reads
// at once and what iOS is handed as an announcement. `role="alert"` is how the live region shows on this tier.
describe('SourceStatementSheet (native) — the field error is announced', () => {
    it.each([
        ['book', 'Add the book or magazine title.'],
        ['publicWeb', 'That isn’t a web link. Paste the page address, like https://example.com/recipe.'],
    ] as const)('the %s error is an alert carrying the message', (answer, message) => {
        renderSheet({ state: { answer, attempted: true } });

        expect(screen.getByRole('alert').textContent).toBe(message);
    });

    it('says nothing before Confirm was pressed', () => {
        renderSheet({ state: { answer: 'book' } });

        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('SourceStatementSheet — paid website', () => {
    it('reveals its own field, sends what is typed as a paidSite change, and shows the lock hint before any choice', () => {
        const { dispatch } = renderSheet({ state: { answer: 'paidSite' } });

        expect(screen.queryByLabelText('Book or magazine title')).toBeNull();
        fireEvent.change(screen.getByLabelText('Website name or address'), { target: { value: 'S' } });
        expect(dispatch).toHaveBeenCalledWith({ type: 'paidSite', text: 'S' });
        // Every third-party answer says it locks at Publish or Make public (ADR-0100).
        expect(screen.getAllByText(/Once you confirm, this answer is locked\./u)).toHaveLength(4);
    });

    it('caps the citation field at the length the server takes', () => {
        renderSheet({ state: { answer: 'paidSite' } });

        expect(screen.getByLabelText('Website name or address').getAttribute('maxlength')).toBe('2000');
    });

    it('shows the citation error under the field, and none before Confirm', () => {
        renderSheet({ state: { answer: 'paidSite', attempted: true } });

        expect(screen.getByText('Add the website’s name or address.')).toBeTruthy();
        expect(screen.getByLabelText('Website name or address')).toBeTruthy();

        cleanup();
        renderSheet({ state: { answer: 'paidSite' } });
        expect(screen.queryByText('Add the website’s name or address.')).toBeNull();
    });

    it('says the lock on the recipe page too', () => {
        renderSheet({ surface: 'recipePage' });

        // Every third-party answer says it locks at Publish or Make public (ADR-0100).
        expect(screen.getAllByText(/Once you confirm, this answer is locked\./u)).toHaveLength(4);
    });
});

/**
 * The footer's two actions are the house `DialogActions` (#391): stacked, main on top, whenever their labels would not fit
 * side by side at the drawn text size, equal shares in a row. The threshold is in text units (`isSideBySide`).
 */
describe('SourceStatementSheet (native) — the footer actions', () => {
    const element = (surface: StatementSurface) => (
        <Asked
            open
            surface={surface}
            state={initialSheet()}
            dispatch={vi.fn()}
            onConfirm={vi.fn()}
            onDismiss={vi.fn()}
        />
    );

    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        observer.observed.clear();
    });

    const dismissOf = (name: string): HTMLElement => pressFrameOf(screen.getByRole('button', { name }));
    // Each button sits in a share, and the shares in the actions' row.
    const rowOf = (name: string): HTMLElement => dismissOf(name).parentElement?.parentElement as HTMLElement;

    function layOut(row: HTMLElement, width: number): void {
        Object.defineProperty(row, 'offsetWidth', { value: width, configurable: true });
        Object.defineProperty(row, 'offsetHeight', { value: 100, configurable: true });
        act(() => {
            reportResize([row]);
        });
        act(() => {
            vi.runOnlyPendingTimers();
        });
    }

    it('stacks a 358 dp phone footer, Publish on top and Keep as draft after it in the tree', () => {
        render(element('editor'));
        layOut(rowOf('Keep as draft'), 358);

        expect(resolvedStyle(rowOf('Keep as draft'), 'flexDirection')).toBe('column-reverse');

        const buttons = screen
            .getAllByRole('button')
            .filter((button) => ['Keep as draft', 'Publish'].includes(button.textContent));

        expect(buttons.map((button) => button.textContent)).toStrictEqual(['Keep as draft', 'Publish']);
    });

    it.each([
        ['editor', 'Keep as draft', 'Publish'],
        ['recipePage', 'Cancel', 'Make public'],
    ] as const)('sits the %s pair side by side in equal shares in a 416 dp dialog', (surface, dismiss, confirm) => {
        render(element(surface));
        layOut(rowOf(dismiss), 416);

        expect(resolvedStyle(rowOf(dismiss), 'flexDirection')).toBe('row');

        for (const name of [dismiss, confirm]) {
            const share = dismissOf(name).parentElement as HTMLElement;

            expect(resolvedStyle(share, 'flexGrow')).toBe('1');
        }
    });

    it('stacks the same 416 dp dialog at the largest text (scale 2)', () => {
        renderWithTamagui(element('editor'), 'light', 2);
        layOut(rowOf('Keep as draft'), 416);

        expect(resolvedStyle(rowOf('Keep as draft'), 'flexDirection')).toBe('column-reverse');
    });
});

describe('SourceStatementSheet (native) — onDismissed (qse #488 round 2, finding 2)', () => {
    it('hands the host onDismissed: called once when the sheet has closed, never while it is open', () => {
        const onDismissed = vi.fn();
        const props = {
            surface: 'editor',
            state: initialSheet(),
            dispatch: vi.fn(),
            onConfirm: vi.fn(),
            onDismiss: vi.fn(),
            onDismissed,
        } as const;
        const { rerender } = render(<Asked open {...props} />);

        expect(onDismissed).not.toHaveBeenCalled();

        act(() => {
            rerender(<Asked open={false} {...props} />);
        });

        expect(onDismissed).toHaveBeenCalledTimes(1);
    });
});
