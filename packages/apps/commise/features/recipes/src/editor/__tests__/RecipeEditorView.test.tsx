// @vitest-environment jsdom
/**
 * The web one-page editor (build spec §7.1–§7.10): the frame, the section index from the one validator, the save
 * status, the action bar's primary by lifecycle, the refused Publish, the parked-write alerts, the resume notice, the
 * discard confirm and the conflict view. The editor's lifecycle is a fake result; this suite is about what the page
 * shows and which command each control issues.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@commise/ui/testing/resize-observer';
import { SnackbarHost, useSnackbar } from '@commise/ui/snackbar';
import { reportResizeOf, resizeObserver } from '@commise/ui/testing/resize-observer';
import { useContext, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeEditorResult } from '../../__fixtures__/editorResult.js';
import { makeFilledRecipeFormValues, withLineKeys } from '../../__fixtures__/index.js';
import { FoodResolutionStatus } from '@kitchensink/recipe-core';
import type { UseRecipeEditorResult } from '../../hooks/useRecipeEditor.js';
import { gutterOf } from '@commise/ui/container-class';

import { EDITOR_GUTTER } from '../editorGutter.js';
import { SectionPresenceContext } from '../sectionPresence.js';
import {
    EDITOR_ACTION_BAR_ID,
    EDITOR_INDEX_ID,
    EDITOR_TOP_CHROME_IDS,
    type RecipeEditorViewProps,
} from '../frameProps.js';
import { RecipeEditorView } from '../RecipeEditorView.js';

afterEach(cleanup);

/** Says whether its section is the one the cook is in, as a leaf reads it. */
function PresenceProbe({ name }: { readonly name: string }): ReactElement {
    return <p>{`${name}: ${useContext(SectionPresenceContext) ? 'here' : 'away'}`}</p>;
}

function view(editor: UseRecipeEditorResult, over: Partial<RecipeEditorViewProps> = {}): ReactElement {
    return (
        <LocaleProvider locale="en">
            <RecipeEditorView
                editor={editor}
                mode="create"
                keep="tabSession"
                pendingEntryText=""
                pendingEntryFieldId={undefined}
                sections={{
                    details: <p>details body</p>,
                    ingredients: <p>ingredients body</p>,
                    steps: <p>steps body</p>,
                    photos: <p>photos body</p>,
                }}
                onClose={vi.fn()}
                onPreview={vi.fn()}
                onOpenMyRecipes={vi.fn()}
                requestLeave={(go) => go()}
                photosAtRisk={false}
                {...over}
            />
        </LocaleProvider>
    );
}

describe('the frame', () => {
    it('is titled by what the cook is doing, never by the recipe`s own title (H1)', () => {
        const { rerender } = render(view(makeEditorResult()));

        expect(screen.getByRole('heading', { level: 1, name: 'New recipe' })).toBeTruthy();

        rerender(view(makeEditorResult({ values: makeFilledRecipeFormValues() }), { mode: 'edit' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Edit recipe' })).toBeTruthy();
    });

    it('holds the four sections in order, each an H2 a jump can focus, with its body', () => {
        render(view(makeEditorResult()));

        const headings = screen.getAllByRole('heading', { level: 2 });

        expect(headings.map((heading) => heading.textContent)).toEqual([
            'Details',
            'Ingredients',
            'Steps',
            'Photos & publish',
        ]);
        expect(headings.map((heading) => [heading.id, heading.getAttribute('tabindex')])).toEqual([
            ['details', '-1'],
            ['ingredients', '-1'],
            ['steps', '-1'],
            ['photos', '-1'],
        ]);
        expect(screen.getByText('steps body')).toBeTruthy();
    });

    it('puts a section`s heading action in its heading row', () => {
        render(view(makeEditorResult(), { headingActions: { steps: <button type="button">Paste steps</button> } }));

        const steps = screen.getByRole('region', { name: 'Steps' });
        expect(within(steps).getByRole('button', { name: 'Paste steps' })).toBeTruthy();
    });

    it('names the section index "Recipe sections" from the one validator', () => {
        render(view(makeEditorResult()));

        expect(screen.getAllByRole('navigation', { name: 'Recipe sections', hidden: true }).length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Sections. Current: Details.', hidden: true })).toBeTruthy();
    });

    /**
     * A paste whose lines are still being read must not read as done (dogfooding PR 132: "Ingredients complete" with 2
     * of 6 lines read). The page's `pastePending` is the paste's own pending fact; the wording is the paste's "Reading…".
     */
    it('shows Ingredients as Reading… in the section index while a paste is pending, never Complete', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() }), { pasteReading: true }));

        const [rail] = screen.getAllByRole('navigation', { name: 'Recipe sections', hidden: true });
        const ingredients = within(rail as HTMLElement).getByRole('link', { name: /^Ingredients/u, hidden: true });

        expect(ingredients.textContent).toContain('Reading…');
        expect(ingredients.textContent).not.toContain('Complete');
    });

    it('shows Ingredients as Complete once nothing is pending', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() }), { pasteReading: false }));

        const [rail] = screen.getAllByRole('navigation', { name: 'Recipe sections', hidden: true });
        const ingredients = within(rail as HTMLElement).getByRole('link', { name: /^Ingredients/u, hidden: true });

        expect(ingredients.textContent).not.toContain('Reading…');
        expect(ingredients.textContent).toContain('Complete');
    });

    it('shows Needs you, not Complete, while a pasted line that failed waits on the cook; Publish waits too', () => {
        render(
            view(makeEditorResult({ values: makeFilledRecipeFormValues() }), {
                pastePending: true,
                pasteReading: false,
                pasteNeedsYou: 2,
            }),
        );

        const [rail] = screen.getAllByRole('navigation', { name: 'Recipe sections', hidden: true });
        const ingredients = within(rail as HTMLElement).getByRole('link', { name: /^Ingredients/u, hidden: true });
        const publish = screen.getByRole('button', { name: 'Publish' });

        expect(ingredients.textContent).toContain('Needs you');
        expect(ingredients.textContent).not.toContain('Complete');
        expect(ingredients.textContent).not.toContain('Needs a match');
        expect(publish.getAttribute('aria-disabled') === 'true' || publish.hasAttribute('disabled')).toBe(true);
    });

    it('says "Ingredients complete" only when the paste has settled, not while lines are still being read', () => {
        const filled = makeEditorResult({ values: makeFilledRecipeFormValues() });
        // Details and Steps are already done, so Ingredients is the first section to become complete.
        const noLines = makeEditorResult({ values: makeFilledRecipeFormValues({ ingredients: [] }) });
        const { rerender } = render(view(noLines, { pasteReading: true }));

        rerender(view(filled, { pasteReading: true }));
        expect(screen.queryByText('Ingredients complete')).toBeNull();

        rerender(view(filled, { pasteReading: false }));
        expect(screen.getAllByText('Ingredients complete')).toHaveLength(1);

        // Said once: a later render, even one that holds Publish for a line that needs the cook, says nothing more.
        rerender(view(filled, { pasteReading: false, pastePending: true }));
        rerender(view(filled, { pasteReading: false }));
        expect(screen.getAllByText('Ingredients complete')).toHaveLength(1);
    });

    it('× never asks: it checkpoints the exit, then leaves', () => {
        const checkpoint = vi.fn();
        const onClose = vi.fn();
        render(view(makeEditorResult({ checkpoint }), { onClose }));

        fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));

        expect(checkpoint).toHaveBeenCalledWith('editorExit');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(checkpoint.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0] ?? 0);
    });

    it('checkpoints when the tab is hidden (TanStack`s focus, which the web drives from visibilitychange)', () => {
        const checkpoint = vi.fn();
        render(view(makeEditorResult({ checkpoint })));

        act(() => {
            focusManager.setFocused(false);
        });
        focusManager.setFocused(undefined);

        expect(checkpoint).toHaveBeenCalledWith('appHidden');
    });

    /**
     * The editor's `checkpoint` is a new function every render, and a checkpoint itself causes renders (the device save,
     * the lane). Hiding is ONE event: a render while still hidden must not checkpoint again, or the page spins in a
     * render–checkpoint loop the moment the cook switches tabs (found in the browser, where it froze the page).
     */
    it('checkpoints once per hiding, however often the page renders while hidden', () => {
        const first = vi.fn();
        const { rerender } = render(view(makeEditorResult({ checkpoint: first })));

        act(() => {
            focusManager.setFocused(false);
        });
        const second = vi.fn();
        rerender(view(makeEditorResult({ checkpoint: second })));
        focusManager.setFocused(undefined);

        expect(first).toHaveBeenCalledTimes(1);
        expect(second).not.toHaveBeenCalled();
    });
});

describe('the content gutter (buildSpec §1.2)', () => {
    // F15 left the editor's frame edge to edge, so the frame owns the page gutter: 16 compact, 24 medium, 32 expanded.
    it('pads the content column with the page gutter at each viewport class, not 16 everywhere', () => {
        render(view(makeEditorResult()));

        const frame = screen.getByRole('heading', { name: 'Details' }).closest('[class*="@container/main"]');
        const classes = frame?.className.split(/\s+/u) ?? [];

        expect(classes).toEqual(expect.arrayContaining(EDITOR_GUTTER.split(' ')));
        expect(classes.filter((name) => /^px-/u.test(name))).toEqual(['px-4']);
    });

    it('makes the PADDED frame the main container, so a 620 px window is a 572 px (narrow) editor like the food page', () => {
        render(view(makeEditorResult()));

        const frame = screen.getByRole('heading', { name: 'Details' }).closest('[class*="@container/main"]');

        // The shell's `<main>` has no gutter on a focused task, so measuring it called 620 px `regular`. The frame holds
        // the gutter AND the rail beside the column, so the container is the width the content gets, whatever its class:
        // the rail, the paste pane and the field layouts all read this one box (the rail's row direction is a CHILD of it).
        expect(frame?.className.split(/\s+/u)).toEqual(expect.arrayContaining(EDITOR_GUTTER.split(' ')));
        // The cap (rail + gap + the 768 list) is on the CHILD that holds the rail and the column: on the padded frame it
        // would count the gutters, and the column would never reach the list width.
        expect(frame?.className).not.toContain('max-w-');
        const row = frame?.querySelector('.\\@wide\\/main\\:flex-row');

        expect(row).not.toBeNull();
        expect(row?.className).toContain('max-w-[calc(15rem+2rem+var(--container-list))]');
    });

    it('spells the spec’s three gutters in Tailwind steps of 4 px (the layout tokens’ numbers)', () => {
        const pxOf = (utility: string): number => Number(utility.replace(/^.*px-/u, '')) * 4;
        const [compact, medium, expanded] = EDITOR_GUTTER.split(' ').map(pxOf);

        expect([compact, medium, expanded]).toEqual([gutterOf(390), gutterOf(700), gutterOf(1000)]);
        expect(EDITOR_GUTTER.split(' ')[1]).toMatch(/^medium:/u);
        expect(EDITOR_GUTTER.split(' ')[2]).toMatch(/^nav:/u);
    });
});

describe('the save status (§7.3)', () => {
    it.each([
        [{ kind: 'unsaved' } as const, undefined],
        [{ kind: 'saved' } as const, 'Saved'],
        [{ kind: 'syncing' } as const, 'Saved in this tab'],
        [{ kind: 'keptOnDevice', store: 'tabSession', awaiting: 'saveChanges' } as const, 'Changes kept in this tab'],
    ])('%j reads %j in the header', (saveStatus, text) => {
        render(view(makeEditorResult({ saveStatus })));

        const header = screen.getByRole('banner');

        if (text === undefined) {
            expect(within(header).queryByText(/Saved|Saving|Changes/)).toBeNull();
        } else {
            expect(within(header).getByText(text)).toBeTruthy();
        }
    });

    it('announces a failure once, politely', () => {
        render(view(makeEditorResult({ saveStatus: { kind: 'syncFailed', failure: 'unknown' } })));

        const live = screen.getAllByRole('status').map((node) => node.textContent);
        expect(live).toContain("Couldn't confirm your save");
    });
});

describe('the action bar', () => {
    it('offers Preview and Publish for a recipe not yet published', () => {
        const onPreview = vi.fn();
        render(view(makeEditorResult(), { onPreview }));

        fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

        expect(onPreview).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
    });

    it('offers Save changes for a published recipe, disabled while there is nothing to save', () => {
        const saveChanges = vi.fn(() => ({ kind: 'send' }) as const);
        const { rerender } = render(view(makeEditorResult({ lifecycle: 'published', saveChanges }), { mode: 'edit' }));

        const disabled = screen.getByRole('button', { name: 'Save changes' });
        expect(disabled.getAttribute('aria-disabled') === 'true' || disabled.hasAttribute('disabled')).toBe(true);

        rerender(
            view(makeEditorResult({ lifecycle: 'published', saveChanges, hasUnsavedChanges: true }), { mode: 'edit' }),
        );
        fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
        expect(saveChanges).toHaveBeenCalledWith('');
    });

    it('Publish waits while pasted lines are still joining the recipe (§7.5.4), and sends nothing', () => {
        const publish = vi.fn(() => ({ kind: 'send' }) as const);
        render(view(makeEditorResult({ publish }), { pastePending: true }));

        const primary = screen.getByRole('button', { name: 'Publish' });
        fireEvent.click(primary);

        expect(primary.getAttribute('aria-disabled') === 'true' || primary.hasAttribute('disabled')).toBe(true);
        expect(publish).not.toHaveBeenCalled();
    });

    describe('Publish asks about lines that have no food yet (R23)', () => {
        const FACTS = { openNames: ['milk', 'bread'], checkingNames: ['cream'], counted: 7, total: 9 };

        it('⛔ asks first, naming the open lines, and sends nothing until the cook says so', () => {
            const publish = vi.fn(() => ({ kind: 'send' }) as const);
            render(
                view(makeEditorResult({ publish, values: makeFilledRecipeFormValues({ cuisine: 'Italian' }) }), {
                    openChoices: { facts: FACTS, chooseNow: vi.fn() },
                }),
            );

            fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

            const sheet = screen.getByRole('dialog', { name: '2 ingredients have no food yet' });

            expect(within(sheet).getByText(/milk and bread/u)).toBeTruthy();
            expect(within(sheet).getByText(/7 of 9/u)).toBeTruthy();
            expect(publish).not.toHaveBeenCalled();
        });

        it('Publish anyway publishes', () => {
            const publish = vi.fn(() => ({ kind: 'send' }) as const);
            render(
                view(makeEditorResult({ publish, values: makeFilledRecipeFormValues({ cuisine: 'Italian' }) }), {
                    openChoices: { facts: FACTS, chooseNow: vi.fn() },
                }),
            );

            fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
            fireEvent.click(screen.getByRole('button', { name: 'Publish anyway' }));

            expect(publish).toHaveBeenCalledExactlyOnceWith('');
        });

        // REWRITTEN: Choose now hands off once the sheet is gone (`PublishOpenChoicesSheet.test.tsx` says why), so the line
        // is opened after the dismissal, not on the press.
        it('Choose now publishes nothing and opens the first open line', async () => {
            const publish = vi.fn(() => ({ kind: 'send' }) as const);
            const chooseNow = vi.fn();
            render(
                view(makeEditorResult({ publish, values: makeFilledRecipeFormValues({ cuisine: 'Italian' }) }), {
                    openChoices: { facts: FACTS, chooseNow },
                }),
            );

            fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
            fireEvent.click(screen.getByRole('button', { name: 'Choose now' }));

            await waitFor(() => expect(chooseNow).toHaveBeenCalledTimes(1));
            expect(publish).not.toHaveBeenCalled();
        });

        it('does not ask when no line needs a pick', () => {
            const publish = vi.fn(() => ({ kind: 'send' }) as const);
            render(
                view(makeEditorResult({ publish, values: makeFilledRecipeFormValues({ cuisine: 'Italian' }) }), {
                    openChoices: { facts: undefined, chooseNow: vi.fn() },
                }),
            );

            fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

            expect(screen.queryByRole('dialog')).toBeNull();
            expect(publish).toHaveBeenCalledTimes(1);
        });
    });

    it('a Publish passes the entry`s uncommitted text to the gate', () => {
        const publish = vi.fn(() => ({ kind: 'send' }) as const);
        render(view(makeEditorResult({ publish }), { pendingEntryText: 'flour' }));

        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

        expect(publish).toHaveBeenCalledWith('flour');
    });

    it('a refused Publish says how many things to fix, and the index switches those sections to Fix', () => {
        const values = makeFilledRecipeFormValues({ title: '', steps: [] });
        const onRefused = vi.fn();
        const refused = {
            kind: 'refused',
            errors: { title: 'titleRequired', steps: 'stepsRequired' },
            section: 'details',
        } as const;
        const publish = vi.fn(() => refused);
        const { rerender } = render(view(makeEditorResult({ values, publish }), { onRefused }));

        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
        expect(onRefused).toHaveBeenCalledWith(refused);

        rerender(view(makeEditorResult({ values, publish, publishAttempted: true }), { onRefused }));

        // Two places by design (A-010b): the action bar's polite line, and the Ready line in Photos & publish, which
        // says the same before Publish is ever pressed (its own tests are below).
        const bar = screen.getByRole('group', { name: 'Recipe actions' }).parentElement;
        expect(within(bar as HTMLElement).getByText('Fix 2 things to publish')).toBeTruthy();
        expect(screen.getAllByText('Fix 1 thing', { exact: true }).length).toBeGreaterThan(0);
    });

    it('a Publish waiting for its answer shows the primary busy', () => {
        render(view(makeEditorResult({ state: { status: 'finishing' } })));

        expect(screen.getByRole('button', { name: 'Publish' }).getAttribute('aria-busy')).toBe('true');
    });
});

describe('the note about lines with no match (owner D20)', () => {
    const SENTENCE = 'Ready to publish. 1 ingredient has no match, so its nutrition is left out.';
    const withUnmatched = () =>
        makeFilledRecipeFormValues({
            ingredients: withLineKeys([
                {
                    isUserEntered: false,
                    ingredientId: '00000000-0000-4000-8000-000000000001',
                    name: 'Oil',
                    quantity: 2,
                },
                {
                    isUserEntered: false,
                    ingredientId: '00000000-0000-4000-8000-000000000002',
                    name: 'Kale',
                    quantity: 1,
                    resolutionStatus: FoodResolutionStatus.NOT_FOUND,
                },
            ]),
        });

    it('says so in the action bar and, as a quiet note, in Photos & publish, with Publish still enabled', () => {
        render(view(makeEditorResult({ values: withUnmatched() })));

        // Two places, one sentence: the bar's ready text, and the note ahead of the section's own controls.
        const [first, second] = screen.getAllByText(SENTENCE);

        expect(screen.getAllByText(SENTENCE)).toHaveLength(2);
        expect(
            [first, second].some(
                (note) =>
                    note !== undefined &&
                    (note.compareDocumentPosition(screen.getByText('photos body')) &
                        Node.DOCUMENT_POSITION_FOLLOWING) !==
                        0,
            ),
        ).toBe(true);
        expect(screen.getByRole('button', { name: 'Publish' }).hasAttribute('disabled')).toBe(false);
    });

    it('says nothing while the recipe is not ready: the fix line speaks instead', () => {
        render(view(makeEditorResult({ values: { ...withUnmatched(), title: '' } })));

        expect(screen.queryByText(/has no match/u)).toBeNull();
    });

    it('says nothing when every line has its match', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() })));

        expect(screen.queryByText(/no match/u)).toBeNull();
    });
});

/**
 * A-010b (build spec §7.7 item 3): the Ready line is ALWAYS in Photos & publish, so the cook can read whether Publish
 * will go through before pressing it. "Fix {n} things to publish" is a link to the first section that needs it.
 */
describe('the Ready line in Photos & publish (A-010b)', () => {
    /** The section's own box: the nearest ancestor of the heading that also holds the section's body. */
    const photosSection = (): HTMLElement => {
        const body = screen.getByText('photos body');
        let box: HTMLElement | null = screen.getByRole('heading', { name: 'Photos & publish' });

        while (box !== null && !box.contains(body)) {
            box = box.parentElement;
        }

        if (box === null) {
            throw new Error('no photos section');
        }

        return box;
    };

    it('says "Ready to publish." for a recipe Publish would accept', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() })));

        expect(within(photosSection()).getByText('Ready to publish.')).toBeTruthy();
        expect(within(photosSection()).queryByRole('button', { name: /^Fix / })).toBeNull();
    });

    it('is there before Publish is ever pressed, for an empty new recipe: it says what to fix', () => {
        render(view(makeEditorResult()));

        expect(within(photosSection()).getByRole('button', { name: /^Fix \d+ things? to publish$/u })).toBeTruthy();
        expect(within(photosSection()).queryByText('Ready to publish.')).toBeNull();
    });

    it('is a link to the first section that needs it: it takes focus to that section`s heading', async () => {
        // jsdom lays nothing out and has no `scrollIntoView`; the jump needs one to call.
        const original = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = vi.fn();
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues({ steps: [] }) })));

        await userEvent.click(within(photosSection()).getByRole('button', { name: 'Fix 1 thing to publish' }));

        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Steps' }));
        Element.prototype.scrollIntoView = original;
    });

    it('is the quiet unmatched sentence when some lines have no match, once, not beside a second ready line', () => {
        const values = makeFilledRecipeFormValues({
            ingredients: withLineKeys([
                {
                    isUserEntered: false,
                    ingredientId: '00000000-0000-4000-8000-000000000002',
                    name: 'Kale',
                    quantity: 1,
                    resolutionStatus: FoodResolutionStatus.NOT_FOUND,
                },
            ]),
        });
        render(view(makeEditorResult({ values })));

        expect(within(photosSection()).getAllByText(/^Ready to publish\./u)).toHaveLength(1);
        expect(within(photosSection()).queryByText('Ready to publish.')).toBeNull();
    });

    it('shows no line for a published recipe: its primary is Save changes', () => {
        render(
            view(makeEditorResult({ lifecycle: 'published', values: makeFilledRecipeFormValues() }), { mode: 'edit' }),
        );

        expect(within(photosSection()).queryByText('Ready to publish.')).toBeNull();
        expect(within(photosSection()).queryByRole('button', { name: /^Fix / })).toBeNull();
    });
});

describe('a parked write (ADR-0057: the cook decides)', () => {
    it('an unknown create warns of a second copy, offers My recipes first, and Save again', () => {
        const retry = vi.fn();
        const onOpenMyRecipes = vi.fn();
        render(
            view(
                makeEditorResult({
                    parked: { failure: 'unknown', kind: 'create' },
                    saveStatus: { kind: 'syncFailed', failure: 'unknown' },
                    retry,
                }),
                { onOpenMyRecipes },
            ),
        );

        const alert = screen.getByRole('alert');
        expect(within(alert).getByText(/you may get two copies/)).toBeTruthy();

        const buttons = within(alert).getAllByRole('button');
        expect(buttons.map((button) => button.textContent)).toEqual(['Check My recipes', 'Save again']);

        fireEvent.click(buttons[1]!);
        fireEvent.click(buttons[0]!);
        expect(retry).toHaveBeenCalledTimes(1);
        expect(onOpenMyRecipes).toHaveBeenCalledTimes(1);
    });

    it('a refused write says the changes are kept in this tab, with Try again', () => {
        const retry = vi.fn();
        render(view(makeEditorResult({ parked: { failure: 'terminal', kind: 'update' }, retry })));

        const alert = screen.getByRole('alert');
        expect(within(alert).getByText("We couldn't save your latest changes. They're kept in this tab.")).toBeTruthy();

        fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(retry).toHaveBeenCalledTimes(1);
    });

    it('a write that is only retrying shows no alert: the status says it', () => {
        render(view(makeEditorResult({ parked: { failure: 'transient', kind: 'update' } })));

        expect(screen.queryByRole('alert')).toBeNull();
    });
});

describe('the resume notice (a published recipe`s device changes, §7.3)', () => {
    it('says when the changes are from, and offers Save changes and Discard (confirmed)', () => {
        const saveChanges = vi.fn(() => ({ kind: 'send' }) as const);
        const discard = vi.fn();
        render(
            view(
                makeEditorResult({
                    lifecycle: 'published',
                    hasUnsavedChanges: true,
                    resume: { savedAt: '2026-10-08T09:00:00.000Z' },
                    saveChanges,
                    discard,
                }),
                { mode: 'edit' },
            ),
        );

        const notice = screen.getByRole('region', { name: /You have changes from/ });
        fireEvent.click(within(notice).getByRole('button', { name: 'Save changes' }));
        expect(saveChanges).toHaveBeenCalledWith('');

        fireEvent.click(within(notice).getByRole('button', { name: 'Discard' }));
        const dialog = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
        expect(discard).toHaveBeenCalledTimes(1);
    });
});

describe('discard (⋯, §7.3)', () => {
    it('asks before discarding a draft, and Keep editing keeps it', async () => {
        const discard = vi.fn();
        render(view(makeEditorResult({ lifecycle: 'neverPublished', recipeId: 'rec_1', discard }), { mode: 'edit' }));

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: 'More editor actions' }));
        await user.click(await screen.findByRole('menuitem', { name: 'Discard draft' }));

        const dialog = await screen.findByRole('alertdialog', { name: 'Discard this draft?' });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
        expect(discard).not.toHaveBeenCalled();
    });
});

describe('the conflict view', () => {
    it('replaces the form while a conflict is open, in the never-published draft`s words', () => {
        const editor = makeEditorResult({
            state: {
                status: 'conflict',
                theirs: {} as never,
                draft: makeFilledRecipeFormValues(),
                mergeSelections: {},
                server: { versionNumber: 4, updatedAt: '2026-10-09T10:00:00.000Z', snapshot: {} as never },
                mineSnapshot: {} as never,
                diff: { rows: [], isEmpty: false } as never,
                versionsBehind: 4,
                neverPublished: true,
                isResolving: false,
            },
        });
        render(view(editor));

        expect(screen.queryByRole('heading', { level: 2, name: 'Details' })).toBeNull();
        // The state's `neverPublished` reaches the view: no "evicted" warning, no version numbers.
        expect(screen.getByRole('heading', { name: 'This draft changed somewhere else' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    /**
     * E9 (build spec §1.2, §10): a focused task's `<main>` gives no gutter, and the conflict view is drawn before the
     * editor's frame, so on a phone its text ran to the screen's edge. The frame owns the gutter, as it does for the
     * load and error states.
     */
    it('⛔ sits inside the editor`s page gutter, like the load and error states', () => {
        const editor = makeEditorResult({
            state: {
                status: 'conflict',
                theirs: {} as never,
                draft: makeFilledRecipeFormValues(),
                mergeSelections: {},
                server: { versionNumber: 4, updatedAt: '2026-10-09T10:00:00.000Z', snapshot: {} as never },
                mineSnapshot: {} as never,
                diff: { rows: [], isEmpty: false } as never,
                versionsBehind: 4,
                neverPublished: true,
                isResolving: false,
            },
        });
        render(view(editor));

        const heading = screen.getByRole('heading', { name: 'This draft changed somewhere else' });
        const gutter = heading.closest(`.${EDITOR_GUTTER.split(' ')[0] ?? ''}`);

        expect(gutter?.className.split(/\s+/u)).toEqual(expect.arrayContaining(EDITOR_GUTTER.split(' ')));
        // Save and Back end a long view, and no editor frame stands here to make the snackbar's room (#642).
        expect(gutter?.className.split(/\s+/u)).toContain('pb-[var(--snackbar-room,0px)]');
    });
});

/**
 * The action bar's pinning (build spec §7.1, `compactHeightLayout.md` A1): sticky at the foot of the page, unless the
 * header and the bar together are taller than half the viewport — a sideways phone with its keyboard open, or 200% text
 * on a small one. Then it scrolls with the page, as its last content. jsdom lays nothing out, so the test plays the
 * browser: the header's and the bar's heights, the viewport's, and a `ResizeObserver` that reports when told.
 */
describe('the action bar unpins past half the viewport (A1)', () => {
    const observers = new Set<() => void>();

    class ResizeObserverStub {
        private readonly report: () => void;

        constructor(callback: ResizeObserverCallback) {
            this.report = () => callback([], this);
        }

        observe(): void {
            observers.add(this.report);
        }

        unobserve(): void {
            observers.delete(this.report);
        }

        disconnect(): void {
            observers.delete(this.report);
        }
    }

    const layOut = (geometry: { readonly header: number; readonly bar: number; readonly viewport: number }): void => {
        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(geometry.viewport);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.tagName === 'HEADER') {
                return new DOMRect(0, 0, 390, geometry.header);
            }

            return this.querySelector('[role="group"][aria-label="Recipe actions"]') !== null &&
                this.contains(screen.getByRole('button', { name: 'Publish' }))
                ? new DOMRect(0, 0, 390, geometry.bar)
                : new DOMRect();
        });
    };

    const reportSizes = (): void => {
        act(() => {
            for (const report of observers) {
                report();
            }
        });
    };

    const bar = (): HTMLElement => {
        const node = screen.getByRole('group', { name: 'Recipe actions' }).parentElement;

        if (node === null) {
            throw new Error('the action bar has no wrapper');
        }

        return node;
    };

    afterEach(() => {
        observers.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('is sticky before anything is measured, so the server render and the first client render agree', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        render(view(makeEditorResult()));

        expect(bar().className).toContain('sticky');
    });

    it('stays sticky on a 390 × 844 phone', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, bar: 72, viewport: 844 });
        render(view(makeEditorResult()));
        reportSizes();

        expect(bar().className).toContain('sticky');
    });

    it('scrolls with the page when the header and the bar take more than half the viewport, and comes back', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, bar: 121, viewport: 300 });
        render(view(makeEditorResult()));
        reportSizes();

        expect(bar().className).not.toContain('sticky');
        // The bar never moves in the page, so a focused control keeps its focus across the change.
        expect(screen.getAllByRole('button', { name: 'Publish' })).toHaveLength(1);
        // The section bar hides too (build spec §7.1), so the header alone holds the top edge; the rail stays.
        expect(screen.queryByRole('button', { name: /^Sections\. Current:/u })).toBeNull();
        expect(screen.getAllByRole('navigation', { name: 'Recipe sections' })).toHaveLength(1);

        vi.restoreAllMocks();
        layOut({ header: 56, bar: 121, viewport: 844 });
        reportSizes();

        expect(bar().className).toContain('sticky');
        expect(screen.getByRole('button', { name: /^Sections\. Current:/u })).toBeTruthy();
    });

    /** The one block that holds the snackbar's room in the form column (#642). */
    const roomBlock = (): Element => {
        const blocks = document.querySelectorAll('[class*="--snackbar-room"]');
        expect(blocks).toHaveLength(1);
        const block = blocks.item(0);
        // It adds only the room: its negative margin cancels the column's gap.
        expect(block.className.split(/\s+/u)).toEqual(['-mt-10', 'h-[var(--snackbar-room,0px)]']);
        expect(block.getAttribute('aria-hidden')).toBe('true');
        expect(bar().parentElement?.className).toContain('gap-10');

        return block;
    };

    it('holds the snackbar room above the pinned bar, so the bar stays under the snackbar', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        render(view(makeEditorResult()));

        expect(bar().previousElementSibling).toBe(roomBlock());
    });

    it('holds the room under the unpinned bar, and the bar is the same element across the change', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        render(view(makeEditorResult()));
        const before = bar();
        layOut({ header: 56, bar: 121, viewport: 300 });
        reportSizes();

        expect(bar()).toBe(before);
        expect(bar().nextElementSibling).toBe(roomBlock());
    });
});

/**
 * E4 (WCAG 2.2 SC 2.4.11; build spec §7.10): "scroll-padding-bottom = the ActionBar height + 16, scroll-padding-top = the
 * header and section bar height". A focused control (Tab, Shift+Tab) is scrolled clear of the sticky chrome. A focused
 * task has no tab bar, so the shell's own `scroll-padding-bottom` (keyed on the tab bar) does not apply to the editor.
 * jsdom lays nothing out, so the test plays the browser: heights by element, and a `ResizeObserver` told when to report.
 */
describe('the document scrolls a focused control clear of the sticky chrome (E4)', () => {
    const observers = new Set<() => void>();

    class ResizeObserverStub {
        private readonly report: () => void;

        constructor(callback: ResizeObserverCallback) {
            this.report = () => callback([], this);
        }

        observe(): void {
            observers.add(this.report);
        }

        unobserve(): void {
            observers.delete(this.report);
        }

        disconnect(): void {
            observers.delete(this.report);
        }
    }

    /** The header, the phone section bar and the action bar, each with the height the browser would give it. */
    const layOut = (geometry: { readonly header: number; readonly index: number; readonly bar: number }): void => {
        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(844);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.tagName === 'HEADER') {
                return new DOMRect(0, 0, 390, geometry.header);
            }

            if (this.id === `${EDITOR_INDEX_ID}-bar`) {
                return new DOMRect(0, geometry.header, 390, geometry.index);
            }

            return this.id === EDITOR_ACTION_BAR_ID
                ? new DOMRect(0, 844 - geometry.bar, 390, geometry.bar)
                : new DOMRect();
        });
    };

    const reportSizes = (): void => {
        act(() => {
            for (const report of observers) {
                report();
            }
        });
    };

    const root = (): CSSStyleDeclaration => document.documentElement.style;

    afterEach(() => {
        observers.clear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('pads the top by the header and the section bar, and the foot by the measured bar plus 16 px', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, index: 44, bar: 72 });
        render(view(makeEditorResult()));
        reportSizes();

        expect(root().scrollPaddingTop).toBe('100px');
        expect(root().getPropertyValue('--foot-reserve')).toBe('88px');
    });

    it('writes no scroll padding of its own at the foot: the stylesheet composes it', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, index: 44, bar: 72 });
        render(view(makeEditorResult()));
        reportSizes();

        expect(root().scrollPaddingBottom).toBe('');
    });

    it('follows the bar: the fix line and the notice make it taller', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, index: 44, bar: 72 });
        render(view(makeEditorResult()));
        reportSizes();
        vi.restoreAllMocks();
        layOut({ header: 56, index: 44, bar: 140 });
        reportSizes();

        expect(root().getPropertyValue('--foot-reserve')).toBe('156px');
    });

    it('asks nothing for the foot while the bar scrolls with the page, and asks again when it pins', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, index: 44, bar: 121 });
        vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(300);
        render(view(makeEditorResult()));
        reportSizes();

        expect(root().getPropertyValue('--foot-reserve')).toBe('');
    });

    // #236: the section bar sticks at `--top-chrome`, which was a constant 3.5rem, so a header that wraps (a narrow phone, text
    // at 200%) was drawn OVER the bar. The frame now carries the header's measured height.
    it('gives the frame the header’s measured height as --top-chrome, and the 3.5rem fallback before it is measured', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 112, index: 44, bar: 72 });
        render(view(makeEditorResult()));

        const frame = screen.getByRole('heading', { level: 1, name: 'New recipe' }).closest('header')?.parentElement;

        expect(frame?.style.getPropertyValue('--top-chrome')).toBe('');
        expect(frame?.className).toContain('[--top-chrome:3.5rem]');

        reportSizes();

        expect(frame?.style.getPropertyValue('--top-chrome')).toBe('112px');
    });

    it('⛔ puts the document back as it found it when the editor goes', () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverStub);
        layOut({ header: 56, index: 44, bar: 72 });
        const { unmount } = render(view(makeEditorResult()));
        reportSizes();
        unmount();

        expect(root().scrollPaddingTop).toBe('');
        expect(root().getPropertyValue('--foot-reserve')).toBe('');
    });
});

/**
 * Popups keep clear of the sticky chrome (`rowEditorOpenDecisions.md` V3-1), and below 960 px that chrome is the
 * header AND the section index's strip or bar stuck under it. The inset reader reads `EDITOR_TOP_CHROME_IDS`, so each
 * sticky top box on the page must carry one of those ids — or a list opening upward slides under the section bar.
 */
describe('the sticky top chrome the popups keep clear of', () => {
    it('names the header, the strip and the phone bar with the ids the inset reader reads', () => {
        render(view(makeEditorResult()));

        const header = screen.getByRole('heading', { level: 1, name: 'New recipe' }).closest('header');
        // The rail and the strip share the index's name; the strip is the second, the one that sticks under the header.
        const [, strip] = screen.getAllByRole('navigation', { name: 'Recipe sections' });
        const bar = screen.getByRole('button', { name: /^Sections\. Current:/u }).parentElement;

        expect([header?.id, strip?.id, bar?.id].sort()).toEqual([...EDITOR_TOP_CHROME_IDS].sort());
    });
});

/**
 * Each section tells the leaves inside it whether it is the section the cook is in (`SectionPresenceContext`), so an
 * event that lands in a section the cook is not in is a state, not an interruption (E2). The page opens in Details.
 */
describe('section presence', () => {
    it('only the current section is here', () => {
        render(
            view(makeEditorResult(), {
                sections: {
                    details: <PresenceProbe name="details" />,
                    ingredients: <PresenceProbe name="ingredients" />,
                    steps: <PresenceProbe name="steps" />,
                    photos: <PresenceProbe name="photos" />,
                },
            }),
        );

        expect(screen.getByText('details: here')).toBeTruthy();
        expect(screen.getByText('ingredients: away')).toBeTruthy();
        expect(screen.getByText('steps: away')).toBeTruthy();
    });
});

/**
 * The browser's own unsaved-changes prompt (finding 1 of the 2026-10-09 review). On web the draft and the outbox journal
 * live in the tab's session storage (D7), so closing the tab loses whatever the server does not hold — for a recipe
 * never published as much as for a published one. REWRITTEN from the guard's old rule, armed only for a published
 * recipe's changes awaiting Save changes.
 */
describe('the unload prompt (web, D7)', () => {
    /** Whether a `beforeunload` now would ask: the listener cancels the event. */
    function asks(): boolean {
        const event = new Event('beforeunload', { cancelable: true });

        window.dispatchEvent(event);

        return event.defaultPrevented;
    }

    it('asks for a never-published draft whose checkpoint has not reached the server', () => {
        render(
            view(
                makeEditorResult({
                    lifecycle: 'neverPublished',
                    values: makeFilledRecipeFormValues(),
                    saveStatus: { kind: 'keptOnDevice', store: 'tabSession', awaiting: 'checkpoint' },
                }),
            ),
        );

        expect(asks()).toBe(true);
    });

    it('asks while a write is still on its way', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues(), saveStatus: { kind: 'syncing' } })));

        expect(asks()).toBe(true);
    });

    it('does not ask once the server holds the draft, nor for a new recipe nobody typed in', () => {
        const { rerender } = render(
            view(makeEditorResult({ values: makeFilledRecipeFormValues(), saveStatus: { kind: 'saved' } })),
        );

        expect(asks()).toBe(false);

        rerender(view(makeEditorResult()));
        expect(asks()).toBe(false);
    });
});

/**
 * Owner ruling 2026-10-17, "Don't allow users to delete while saving". While a write of the recipe is on the wire the ⋯
 * Discard item, the open confirm's Discard and the resume notice's Discard are all unavailable, each saying why in words a
 * screen reader reads; they work again once the write settles.
 */
describe('Discard while the recipe is saving (owner ruling 2026-10-17)', () => {
    const saving = (over: Parameters<typeof makeEditorResult>[0] = {}) =>
        makeEditorResult({ lifecycle: 'neverPublished', recipeId: 'rec_1', writeInFlight: true, ...over });

    it('⛔ the ⋯ item is unavailable, described by "Saving…", and choosing it opens no confirm', async () => {
        const discard = vi.fn();
        render(view(saving({ discard }), { mode: 'edit' }));
        const user = userEvent.setup();

        await user.click(screen.getByRole('button', { name: 'More editor actions' }));
        const item = await screen.findByRole('menuitem', { name: 'Discard draft' });
        const describedBy = item.getAttribute('aria-describedby');

        expect(item.getAttribute('aria-disabled')).toBe('true');
        expect(describedBy === null ? undefined : document.getElementById(describedBy)?.textContent).toBe('Saving…');

        await user.click(item);

        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(discard).not.toHaveBeenCalled();
    });

    it('⛔ the item works again after the write settles', async () => {
        const { rerender } = render(view(saving(), { mode: 'edit' }));
        const user = userEvent.setup();

        rerender(view(saving({ writeInFlight: false }), { mode: 'edit' }));
        await user.click(screen.getByRole('button', { name: 'More editor actions' }));
        const item = await screen.findByRole('menuitem', { name: 'Discard draft' });

        expect(item.getAttribute('aria-disabled')).toBeNull();

        await user.click(item);

        expect(await screen.findByRole('alertdialog', { name: 'Discard this draft?' })).toBeTruthy();
    });

    it('⛔ a confirm that is already open when the write starts disables its Discard and says why', async () => {
        const discard = vi.fn();
        const { rerender } = render(view(saving({ writeInFlight: false, discard }), { mode: 'edit' }));
        const user = userEvent.setup();

        await user.click(screen.getByRole('button', { name: 'More editor actions' }));
        await user.click(await screen.findByRole('menuitem', { name: 'Discard draft' }));
        rerender(view(saving({ discard }), { mode: 'edit' }));

        const dialog = await screen.findByRole('alertdialog', { name: 'Discard this draft?' });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

        expect(within(dialog).getByRole('status').textContent).toBe('Saving…');
        expect(discard).not.toHaveBeenCalled();
    });

    it('⛔ the resume notice`s Discard is unavailable too, and opens no confirm', () => {
        render(
            view(
                makeEditorResult({
                    lifecycle: 'published',
                    hasUnsavedChanges: true,
                    resume: { savedAt: '2026-10-08T09:00:00.000Z' },
                    writeInFlight: true,
                }),
                { mode: 'edit' },
            ),
        );
        const notice = screen.getByRole('region', { name: /You have changes from/ });
        const discard = within(notice).getByRole('button', { name: 'Discard' });

        fireEvent.click(discard);

        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(within(notice).getByText('Saving…')).toBeTruthy();
        expect((discard as HTMLButtonElement).disabled || discard.getAttribute('aria-disabled') === 'true').toBe(true);
    });
});

/**
 * A confirmed Discard the outbox is being asked to take: the confirm stays open and busy, saying so in words. (REWRITTEN
 * from "a Discard that waits for its create": the wait is gone, owner ruling 2026-10-17; the busy confirm remains for the
 * moment the outbox is asked.)
 */
describe('a Discard the outbox is being asked to take', () => {
    it('keeps the confirm open, busy, saying "Discarding…"; Keep editing is offered', () => {
        const cancelDiscard = vi.fn();
        const discard = vi.fn();
        render(
            view(makeEditorResult({ values: makeFilledRecipeFormValues(), discarding: true, cancelDiscard, discard })),
        );

        const dialog = screen.getByRole('alertdialog', { name: 'Discard this draft?' });
        expect(within(dialog).getByRole('status').textContent).toBe('Discarding…');

        fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
        expect(discard).not.toHaveBeenCalled();

        fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
        expect(cancelDiscard).toHaveBeenCalledTimes(1);
    });
});

/**
 * A Discard storage refused (GATE round 3, Minor 2): nothing was removed and the draft is still there. The confirm
 * stays open saying so, Discard tries again, and Keep editing dismisses it.
 */
describe('a Discard storage refused', () => {
    it('keeps the confirm open saying nothing was removed; Discard tries again, Keep editing dismisses it', () => {
        const cancelDiscard = vi.fn();
        const discard = vi.fn();
        render(
            view(
                makeEditorResult({ values: makeFilledRecipeFormValues(), discardFailed: true, cancelDiscard, discard }),
            ),
        );

        const dialog = screen.getByRole('alertdialog', { name: 'Discard this draft?' });
        expect(
            within(dialog).getByText("We couldn't discard. Nothing was removed, so you can try again."),
        ).toBeTruthy();

        fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
        expect(discard).toHaveBeenCalledTimes(1);

        fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
        expect(cancelDiscard).toHaveBeenCalledTimes(1);
    });
});

/**
 * What the cook hears when a paste settles (designer rulings): ONE string, "Added 6 ingredients. Ingredients complete.",
 * composed in the editor's one polite region (the section no longer speaks the count itself); "Needs you" is never
 * announced (the block already says "N lines need you"); a typed completion and a resolved last line still say
 * "Ingredients complete", once.
 */
describe('the polite region when a paste settles (web)', () => {
    const FILLED = makeEditorResult({ values: makeFilledRecipeFormValues() });
    const NO_LINES = makeEditorResult({ values: makeFilledRecipeFormValues({ ingredients: [] }) });
    const said = () => screen.queryAllByText(/Added \d|Ingredients complete/u).map((node) => node.textContent);

    it('says exactly one string at settle: the count and the completion together', () => {
        const { rerender } = render(view(NO_LINES, { pasteReading: true }));

        rerender(view(FILLED, { pasteReading: false, pasteAdded: { count: 6, occurrence: 1 } }));

        expect(said()).toEqual(['Added 6 ingredients. Ingredients complete.']);
    });

    it('says only the count when the settle does not complete Ingredients', () => {
        const { rerender } = render(view(NO_LINES, { pasteReading: true }));

        rerender(view(NO_LINES, { pasteReading: false, pasteNeedsYou: 2, pasteAdded: { count: 4, occurrence: 1 } }));

        expect(said()).toEqual(['Added 4 ingredients.']);
    });

    it('says nothing when a failed line starts to wait on the cook: Needs you has no announcement', () => {
        const { rerender } = render(view(FILLED, { pasteReading: true }));

        rerender(view(FILLED, { pasteReading: false, pasteNeedsYou: 1 }));

        expect(said()).toEqual([]);
    });

    it('says "Ingredients complete" once when the last waiting line is resolved', () => {
        const { rerender } = render(view(FILLED, { pasteNeedsYou: 1 }));

        rerender(view(FILLED, { pasteNeedsYou: 0 }));
        expect(said()).toEqual(['Ingredients complete']);

        rerender(view(FILLED, { pasteNeedsYou: 0, pastePending: true }));
        expect(said()).toEqual(['Ingredients complete']);
    });

    it('still says "Ingredients complete" once for a line the cook typed', () => {
        const { rerender } = render(view(NO_LINES));

        rerender(view(FILLED));

        expect(said()).toEqual(['Ingredients complete']);
    });
});

/**
 * A leave that would lose photos asks first (staff-architect and GATE reviews, 2026-11-10). The ask comes BEFORE the
 * exit checkpoint: a cook who answers Stay has not left, so nothing records a leave.
 */
describe('× asks before it leaves', () => {
    it('the exit checkpoint and the close wait for the leave to go', () => {
        const checkpoint = vi.fn();
        const onClose = vi.fn();
        let proceed: (() => void) | undefined;
        render(
            view(makeEditorResult({ checkpoint }), {
                onClose,
                requestLeave: (go) => {
                    proceed = go;
                },
            }),
        );

        fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));

        expect(checkpoint).not.toHaveBeenCalledWith('editorExit');
        expect(onClose).not.toHaveBeenCalled();

        act(() => proceed?.());

        expect(checkpoint).toHaveBeenCalledWith('editorExit');
        expect(onClose).toHaveBeenCalledOnce();
    });
});

/**
 * ADR-0095 (web): a paste into ANY field of the editor, by the keyboard or the context menu, marks the draft as pasted: the
 * cook's own words in a field they typed into are not, and a paste is not asked about where it landed.
 */
describe('a paste into the page', () => {
    it('marks the draft as pasted', () => {
        const setField = vi.fn();
        render(view(makeEditorResult({ setField })));

        fireEvent.paste(screen.getByText('details body'), { clipboardData: { getData: () => 'Pasted words' } });

        expect(setField).toHaveBeenCalledWith('pasted', true);
    });

    it('marks nothing while the cook types', async () => {
        const setField = vi.fn();
        render(view(makeEditorResult({ setField })));

        await userEvent.setup().click(screen.getByText('details body'));

        expect(setField).not.toHaveBeenCalled();
    });
});

describe('the snackbar follows the action bar while it shows', () => {
    /** The host's region is the status that is placed from the foot; the page has others. */
    const hostBottom = (): string | undefined =>
        screen.getAllByRole('status').find((region) => region.style.bottom !== '')?.style.bottom;

    const ShowButton = (): ReactElement => {
        const { show } = useSnackbar();

        return (
            <button type="button" onClick={() => show({ message: 'Saved' })}>
                show
            </button>
        );
    };

    afterEach(() => {
        resizeObserver.observed.clear();
        vi.restoreAllMocks();
    });

    it('sits 16 above the bar, and moves with the bar when it grows after the snackbar showed', () => {
        let barHeight = 80;

        Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            const isBar = this.id === EDITOR_ACTION_BAR_ID;

            return { height: isBar ? barHeight : 0, top: isBar ? 800 - barHeight : 0, bottom: 0 } as DOMRect;
        });
        render(
            <SnackbarHost>
                <ShowButton />
                {view(makeEditorResult())}
            </SnackbarHost>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'show' }));

        expect(hostBottom()).toBe('96px');

        barHeight = 144;
        act(() => {
            reportResizeOf(resizeObserver.observed);
        });

        // Kills: an editor that never tells the host its bar resized, which leaves the snackbar over the action bar.
        expect(hostBottom()).toBe('160px');
    });
});
