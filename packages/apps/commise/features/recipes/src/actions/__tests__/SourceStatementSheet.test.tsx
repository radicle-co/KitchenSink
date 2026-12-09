// @vitest-environment jsdom
/**
 * Component tests for the web `SourceStatementSheet` (ADR-0095): "where is this recipe from?", asked before a pasted recipe
 * goes public. Written from the spec's state table: choosing, answered (each answer), the revealed field, the field error,
 * busy, error, and every dismiss route. The sheet is a pure render of its state, so each case hands it a state.
 *
 * The rows a mutant must not survive: the confirm is refused (not pressable, still focusable) until an answer is chosen; the
 * editor offers six answers and the recipe page five; the revealed field and its error are the answer's own; while busy the
 * list and the dismiss are disabled and Escape is ignored; the effect line is always drawn.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStatementSheet } from '../useStatementSheet.js';
import { initialSheet, type StatementSheetState, type StatementSurface } from '../sourceStatement.js';
import { SourceStatementSheet } from '../SourceStatementSheet.js';
import type { SourceStatementSheetProps } from '../sourceStatementSheetProps.js';
import { useStatementSheetView, type UseStatementSheetViewOptions } from '../useStatementSheetView.js';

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

const dialog = () => screen.getByRole('dialog', { name: 'Where is this recipe from?' });

describe('SourceStatementSheet (web) — choosing', () => {
    it('is a dialog named by its title, described by the body and the effect line', () => {
        renderSheet();

        expect(
            screen.getByRole('dialog', {
                name: 'Where is this recipe from?',
                description:
                    /Part of this recipe was pasted in\. Before it goes public, tell us where it’s from\..*If your answer isn’t true/u,
            }),
        ).toBeTruthy();
    });

    it('a row sheet has no body, so its description is the effect line alone', () => {
        renderSheet({ surface: 'firstAnswer' });

        expect(
            screen.getByRole('dialog', {
                name: 'Where is this recipe from?',
                description: 'If your answer isn’t true, we can remove the recipe and limit your account.',
            }),
        ).toBeTruthy();
    });

    it('a row sheet draws no empty paragraph and no body id, and describes itself by its effect line only', () => {
        renderSheet({ surface: 'firstAnswer' });

        const empty = [...dialog().querySelectorAll('p')].filter((p) => p.textContent === '');

        expect(empty).toEqual([]);
        expect(dialog().querySelectorAll('[id$="-body"]')).toHaveLength(0);
        // The dialog describes itself by the one line it has (the effect), never by a body id that names nothing.
        const described = (dialog().getAttribute('aria-describedby') ?? '').split(' ');

        expect(described).toHaveLength(1);
        expect(document.getElementById(described[0] ?? '')?.textContent).toBeTruthy();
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

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('offers six answers on the editor, in order, none checked, and the radio group is named by the title', () => {
        renderSheet();

        const group = within(dialog()).getByRole('radiogroup', { name: 'Where is this recipe from?' });
        const radios = within(group).getAllByRole('radio');

        expect(radios.map((radio) => radio.textContent)).toEqual([
            expect.stringContaining('I wrote this'),
            expect.stringContaining('From a web page'),
            expect.stringContaining('From a paid website'),
            expect.stringContaining('From a cookbook or magazine'),
            expect.stringContaining('From another person'),
            expect.stringContaining('Publish privately'),
        ]);
        expect(within(group).queryByRole('radio', { checked: true })).toBeNull();
    });

    it('offers five answers on the recipe page, with no way to publish privately', () => {
        renderSheet({ surface: 'recipePage' });

        expect(
            within(dialog())
                .getAllByRole('radio')
                .map((radio) => radio.textContent),
        ).toEqual([
            expect.stringContaining('I wrote this'),
            expect.stringContaining('From a web page'),
            expect.stringContaining('From a paid website'),
            expect.stringContaining('From a cookbook or magazine'),
            expect.stringContaining('From another person'),
        ]);
        expect(screen.queryByRole('radio', { name: 'Publish privately' })).toBeNull();
    });

    it('draws the confirm as refused, and still focusable, until an answer is chosen', async () => {
        const { onConfirm } = renderSheet();
        const confirm = screen.getByRole('button', { name: 'Publish' });

        expect(confirm.getAttribute('aria-disabled')).toBe('true');
        confirm.focus();
        expect(document.activeElement).toBe(confirm);
        await userEvent.click(confirm);
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('says what the answer does in the footer, before the confirm', () => {
        renderSheet();

        expect(
            screen.getByText('If your answer isn’t true, we can remove the recipe and limit your account.'),
        ).toBeTruthy();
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

    it('reports a picked answer', async () => {
        const { dispatch } = renderSheet();

        await userEvent.click(screen.getByRole('radio', { name: 'From a web page' }));

        expect(dispatch).toHaveBeenCalledWith({ type: 'choose', answer: 'publicWeb' });
    });
});

describe('SourceStatementSheet (web) — answered', () => {
    it.each([
        ['authored', 'I wrote this'],
        ['publicWeb', 'From a web page'],
        ['paidSite', 'From a paid website'],
        ['book', 'From a cookbook or magazine'],
        ['fromPerson', 'From another person'],
        ['publishPrivately', 'Publish privately'],
    ] as const)('checks %s, enables the confirm, and confirming reports it', async (answer, name) => {
        const { onConfirm } = renderSheet({
            state: { answer, link: 'https://example.com/r', bookTitle: 'Joy', paidSite: 'Sam' },
        });

        expect(screen.getByRole('radio', { name, checked: true })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Publish' }).getAttribute('aria-disabled')).not.toBe('true');
        await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('describes "I wrote this" by its hint, and every other answer by the private hint', () => {
        renderSheet();

        expect(
            screen.getByRole('radio', {
                name: 'I wrote this',
                description:
                    'It’s my own recipe, in my own words, and any photos are mine. It isn’t copied from a website, book or another person. Goes public.',
            }),
        ).toBeTruthy();
        // Publish confirms the source, so every third-party answer says it locks (ADR-0100): the note follows the hint.
        expect(
            screen.getByRole('radio', {
                name: 'From a web page',
                description: 'Stays private to you. Once you confirm, this answer is locked.',
            }),
        ).toBeTruthy();
        expect(
            screen.getByRole('radio', {
                name: 'From another person',
                description:
                    'A recipe someone gave you, like family or a friend. Stays private to you. Once you confirm, this answer is locked.',
            }),
        ).toBeTruthy();
        // The editor's own fifth answer says what it is in its label alone.
        expect(screen.getByRole('radio', { name: 'Publish privately', description: '' })).toBeTruthy();
    });

    it('reveals the link field for a web page only, reporting what is typed', async () => {
        const { dispatch } = renderSheet({ state: { answer: 'publicWeb' } });

        expect(screen.queryByLabelText('Book or magazine title')).toBeNull();
        await userEvent.type(screen.getByLabelText('Link to the page'), 'h');
        expect(dispatch).toHaveBeenCalledWith({ type: 'link', text: 'h' });
    });

    it('reveals the title field for a cookbook only', async () => {
        const { dispatch } = renderSheet({ state: { answer: 'book' } });

        expect(screen.queryByLabelText('Link to the page')).toBeNull();
        await userEvent.type(screen.getByLabelText('Book or magazine title'), 'J');
        expect(dispatch).toHaveBeenCalledWith({ type: 'bookTitle', text: 'J' });
    });

    it('reveals no field for the other answers', () => {
        renderSheet({ state: { answer: 'authored' } });

        expect(screen.queryByRole('textbox')).toBeNull();
    });
});

describe('SourceStatementSheet (web) — field error', () => {
    it('shows the book title error on the field: invalid, described by the error, and taking focus', () => {
        // A Confirm just failed, so the state carries the pending focus request (`focusPending`).
        renderSheet({ state: { answer: 'book', attempted: true, focusPending: true } });

        const field = screen.getByLabelText('Book or magazine title');

        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByText('Add the book or magazine title.')).toBeTruthy();
        expect(document.activeElement).toBe(field);
        expect(field.getAttribute('aria-describedby')).toContain(
            screen.getByText('Add the book or magazine title.').id,
        );
    });

    it.each([
        ['', 'That isn’t a web link. Paste the page address, like https://example.com/recipe.'],
        ['soup', 'That isn’t a web link. Paste the page address, like https://example.com/recipe.'],
        ['https://commise.app/recipes/1', 'That’s a Commise link. Paste the link of the page you copied from.'],
    ])('says why the link %j cannot be used', (link, message) => {
        renderSheet({ state: { answer: 'publicWeb', attempted: true, link } });

        expect(screen.getByText(message)).toBeTruthy();
        expect(screen.getByLabelText('Link to the page').getAttribute('aria-invalid')).toBe('true');
    });

    it('shows no error before Confirm was pressed', () => {
        renderSheet({ state: { answer: 'book' } });

        expect(screen.queryByText('Add the book or magazine title.')).toBeNull();
    });
});

describe('SourceStatementSheet (web) — busy and error', () => {
    it('busy: the confirm is busy, the list and the dismiss are disabled, and the status is said', () => {
        renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'busy' } });

        expect(screen.getByRole('button', { name: 'Make public' }).getAttribute('aria-busy')).toBe('true');
        expect(
            within(dialog())
                .getAllByRole('radio')
                .every((radio) => (radio as HTMLButtonElement).disabled),
        ).toBe(true);
        expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    });

    // The designer's approval fixes: the sheet itself says it is busy, so a screen reader hears that the whole question is waiting.
    it('busy: the sheet is aria-busy, and it is not while the cook is answering', () => {
        renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'busy' } });
        expect(dialog().getAttribute('aria-busy')).toBe('true');

        cleanup();
        renderSheet({ surface: 'recipePage', state: { answer: 'authored' } });
        expect(dialog().getAttribute('aria-busy')).toBeNull();
    });

    it('busy: Escape, the Close control and the dismiss do not dismiss it', async () => {
        const { onDismiss } = renderSheet({ surface: 'recipePage', state: { answer: 'authored', status: 'busy' } });

        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onDismiss).not.toHaveBeenCalled();
    });

    it('error: an alert above the footer, the confirm retries, and Close dismisses', async () => {
        const { onConfirm, onDismiss } = renderSheet({
            surface: 'recipePage',
            state: { answer: 'authored', status: 'failed' },
        });

        expect(screen.getByRole('alert').textContent).toBe('We couldn’t change who can see this recipe. Try again.');
        await userEvent.click(screen.getByRole('button', { name: 'Make public' }));
        expect(onConfirm).toHaveBeenCalledTimes(1);
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });
});

describe('SourceStatementSheet (web) — dismiss', () => {
    it('Keep as draft dismisses, and sends nothing', async () => {
        const { onConfirm, onDismiss } = renderSheet();

        await userEvent.click(screen.getByRole('button', { name: 'Keep as draft' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it('Escape and the Close control dismiss too, as one route', async () => {
        const { onDismiss } = renderSheet();

        fireEvent.keyDown(dialog(), { key: 'Escape' });
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));

        expect(onDismiss).toHaveBeenCalledTimes(2);
    });

    it('Cancel dismisses on the recipe page', async () => {
        const { onDismiss } = renderSheet({ surface: 'recipePage' });

        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onDismiss).toHaveBeenCalledTimes(1);
    });
});

describe('SourceStatementSheet (web) — focus on a failed Confirm', () => {
    /** The sheet wired to its real state, as a host wires it. */
    function Hosted() {
        const sheet = useStatementSheet({ locale: 'en', surface: 'editor', recipeConfirmed: false, onAnswer: vi.fn() });

        return (
            <Asked
                open
                surface="editor"
                state={sheet.state}
                dispatch={sheet.dispatch}
                onConfirm={sheet.confirm}
                onDismiss={vi.fn()}
            />
        );
    }

    it('moves focus back to the field on every failed Confirm, not only the first', async () => {
        const user = userEvent.setup();

        render(<Hosted />);
        await user.click(screen.getByRole('radio', { name: /From a cookbook or magazine/u }));

        const field = screen.getByLabelText('Book or magazine title');
        const confirm = screen.getByRole('button', { name: 'Publish' });

        await user.click(confirm);
        expect(document.activeElement).toBe(field);

        await user.click(confirm);
        expect(document.activeElement).toBe(field);
    });
});

describe('SourceStatementSheet — paid website', () => {
    it('reveals its own field, sends what is typed as a paidSite change, and shows the lock hint before any choice', async () => {
        const { dispatch } = renderSheet({ state: { answer: 'paidSite' } });

        expect(screen.queryByLabelText('Book or magazine title')).toBeNull();
        await userEvent.type(screen.getByLabelText('Website name or address'), 'S');
        expect(dispatch).toHaveBeenCalledWith({ type: 'paidSite', text: 'S' });
        // Paid website and person lock when stated, and Publish confirms web and book too: every third-party answer says it.
        expect(screen.getAllByText(/Once you confirm, this answer is locked\./u)).toHaveLength(4);
    });

    it('caps the citation field at the length the server takes', () => {
        renderSheet({ state: { answer: 'paidSite' } });

        expect(screen.getByLabelText('Website name or address').getAttribute('maxlength')).toBe('2000');
    });

    it('shows the citation error on the field, linked to it, taking focus', () => {
        renderSheet({ state: { answer: 'paidSite', attempted: true, focusPending: true } });

        const field = screen.getByLabelText('Website name or address');

        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByText('Add the website’s name or address.')).toBeTruthy();
        expect(document.activeElement).toBe(field);
    });

    it('says the lock on the recipe page too', () => {
        renderSheet({ surface: 'recipePage' });

        expect(screen.getAllByText(/Once you confirm, this answer is locked\./u)).toHaveLength(4);
    });
});

/**
 * The footer's two actions are the house `DialogActions` (#391): stacked main-on-top below 400 px of the row's own width,
 * equal shares from it, tree order dismiss then confirm. The container query is the stylesheet's; jsdom pins the classes.
 */
describe('SourceStatementSheet (web) — the footer actions', () => {
    it.each([
        ['editor', 'Keep as draft', 'Publish'],
        ['recipePage', 'Cancel', 'Make public'],
    ] as const)('lays the %s pair out as DialogActions 400 with equal shares', (surface, dismiss, confirm) => {
        renderSheet({ surface });

        const row = screen.getByRole('button', { name: dismiss }).closest('[data-dialog-actions]')
            ?.firstElementChild as HTMLElement;
        const classes = (row.getAttribute('class') ?? '').split(/\s+/u);

        expect(classes).toEqual(
            expect.arrayContaining([
                'flex-col-reverse',
                '@[25rem]/dialog:flex-row',
                '@[25rem]/dialog:*:flex-1',
                '@[25rem]/dialog:*:min-w-0',
            ]),
        );
        expect([...row.querySelectorAll('button')].map((button) => button.textContent)).toStrictEqual([
            dismiss,
            confirm,
        ]);
    });
});
