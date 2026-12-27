/**
 * The native one-page editor (build spec §7, §7.12): the same model as the web leaf (`useEditorPage`), drawn natively —
 * the four sections under one scroller, the section index, the action bar outside the scroller, the notices, the
 * discard confirm, and the conflict view. The editor's lifecycle is a fake result.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { act, cleanup, screen, within } from '@testing-library/react';
// Its leaves draw through the design system's Tamagui `Text` (ADR-0080), so the tree renders in its provider.
import { render } from '@commise/ui/testing/tamagui';
import { fireEvent } from '@testing-library/dom';
import { useContext, type ReactElement } from 'react';
import { AccessibilityInfo, Text, type LayoutChangeEvent } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeEditorResult } from '../../__fixtures__/editorResult.js';
import { makeFilledRecipeFormValues, makeQueueItem, withLineKeys } from '../../__fixtures__/index.js';
import { titleFieldId } from '../../form/fieldIds.js';
import { Input } from '@commise/ui/input';
import { nativeTokens } from '@commise/ui/native';
import { ReportFootHeightContext } from '@commise/ui/popup-insets';
import { SnackbarClearanceContext } from '@commise/ui/snackbar';
import { FoodResolutionStatus } from '@kitchensink/recipe-core';
import type { RecipeFormErrors } from '../../form/validate.js';
import type { UseRecipeEditorResult } from '../../hooks/useRecipeEditor.js';
import { SectionPresenceContext } from '../sectionPresence.js';
import type { RecipeEditorViewProps } from '../frameProps.js';
// Explicit `.native.js` — tsc and the native config's resolver both map it to the `.native.tsx` leaf.
import { RecipeEditorView } from '../RecipeEditorView.native.js';
import { RecipePhotoManager } from '../../photos/RecipePhotoManager.native.js';

const { keyboard, win, reveal } = vi.hoisted(() => ({
    keyboard: { shown: false },
    win: { width: undefined as number | undefined },
    // The scroller the editor hands the field reveal on its latest render.
    reveal: {
        scroller: undefined as { readonly current: unknown } | undefined,
        // How much of the visible area's foot the editor says is covered.
        footCover: undefined as number | undefined,
        // The reveal host the editor drew with on its latest render: the test reports the visible area through it.
        host: undefined as { readonly onViewportLayout: (event: LayoutChangeEvent) => void } | undefined,
    },
}));

// The real field reveal, with the scroller it is handed recorded: react-native-web lays nothing out, so the reveal's
// own measuring never runs here, and what the editor wires into it is what this file can see.
vi.mock('@commise/ui/field-reveal', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@commise/ui/field-reveal')>();

    return {
        ...actual,
        useFieldRevealHost: (...[scroller, footCover]: Parameters<typeof actual.useFieldRevealHost>) => {
            reveal.scroller = scroller;
            reveal.footCover = footCover;
            // react-native-web's scroller never answers a native measure, so the host is handed one that has nothing to
            // measure: a target is then shown at once, which is what these cases are about.
            const host = actual.useFieldRevealHost({
                current:
                    scroller.current === null ? null : { getNativeScrollRef: () => null, scrollTo: () => undefined },
            });
            reveal.host = host;

            return host;
        },
    };
});

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
        // A window width a test sets; unset, the real one.
        useWindowDimensions: () =>
            win.width === undefined
                ? actual.useWindowDimensions()
                : { ...actual.useWindowDimensions(), width: win.width },
        // The on-screen keyboard, as `useKeyboardShown` reads it: a test sets `keyboard.shown` before rendering.
        Keyboard: {
            ...actual.Keyboard,
            isVisible: () => keyboard.shown,
            metrics: () => (keyboard.shown ? { screenX: 0, screenY: 500, width: 390, height: 300 } : undefined),
            addListener: () => ({ remove: () => undefined }),
        },
    };
});

afterEach(() => {
    cleanup();
    keyboard.shown = false;
    win.width = undefined;
    reveal.scroller = undefined;
    reveal.footCover = undefined;
    reveal.host = undefined;
    vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
});

/** Says whether its section is the one the cook is in, as a leaf reads it. */
function PresenceProbe({ name }: { readonly name: string }): ReactElement {
    return <Text>{`${name}: ${useContext(SectionPresenceContext) ? 'here' : 'away'}`}</Text>;
}

/** Whether the action bar lies inside the box that holds every section: the scroller's content. */
function barInContent(): boolean {
    const last = screen.getByRole('heading', { name: 'Photos & publish' });
    let box: HTMLElement | null = screen.getByRole('heading', { name: 'Details' });

    while (box !== null && !box.contains(last)) {
        box = box.parentElement;
    }

    return box?.contains(screen.getByRole('group', { name: 'Recipe actions' })) === true;
}

function view(editor: UseRecipeEditorResult, over: Partial<RecipeEditorViewProps> = {}): ReactElement {
    return (
        <LocaleProvider locale="en">
            <RecipeEditorView
                editor={editor}
                mode="create"
                keep="disk"
                pendingEntryText=""
                pendingEntryFieldId={undefined}
                sections={{
                    details: <></>,
                    ingredients: <></>,
                    steps: <></>,
                    photos: <></>,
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

/**
 * A paste whose lines are still being read must not read as done (dogfooding PR 132). The same fact as the web leaf's:
 * `pastePending` reaches the one section policy, so the native index and its polite announcement follow it.
 */
describe('Ingredients while a paste is still being read', () => {
    it('shows Needs you, not Complete, for a failed pasted line, in the sections sheet', () => {
        render(
            view(makeEditorResult({ values: makeFilledRecipeFormValues() }), {
                pastePending: true,
                pasteReading: false,
                pasteNeedsYou: 2,
            }),
        );
        fireEvent.click(screen.getByRole('button', { name: /^Sections\. Current:/u }));

        expect(screen.getAllByText('Needs you').length).toBeGreaterThan(0);
        expect(screen.queryByText('Reading…')).toBeNull();
    });

    it('shows Reading… for Ingredients in the sections sheet', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() }), { pasteReading: true }));
        fireEvent.click(screen.getByRole('button', { name: /^Sections\. Current:/u }));

        expect(screen.getAllByText('Reading…').length).toBeGreaterThan(0);
    });

    it('does not show Reading… once nothing is pending', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() }), { pasteReading: false }));
        fireEvent.click(screen.getByRole('button', { name: /^Sections\. Current:/u }));

        expect(screen.queryByText('Reading…')).toBeNull();
    });

    it('says "Ingredients complete" only when the paste has settled', () => {
        const noLines = makeEditorResult({ values: makeFilledRecipeFormValues({ ingredients: [] }) });
        const filled = makeEditorResult({ values: makeFilledRecipeFormValues() });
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
});

describe('the content gutter (buildSpec §1.2)', () => {
    /** The first ancestor of the Details heading that pads its content, i.e. the scroller's content container. */
    const paddingOf = (): string => {
        let node: HTMLElement | null = screen.getByRole('heading', { name: 'Details' });

        while (node !== null && Number.parseFloat(getComputedStyle(node).paddingLeft) === 0) {
            node = node.parentElement;
        }

        return node === null ? '' : getComputedStyle(node).paddingLeft;
    };

    it.each([
        { width: 390, gutter: '16px' },
        { width: 700, gutter: '24px' },
        { width: 1000, gutter: '32px' },
    ])('pads the content $gutter at a $width pt window', ({ width, gutter }) => {
        win.width = width;
        render(view(makeEditorResult()));

        expect(paddingOf()).toBe(gutter);
    });
});

describe('the native editor', () => {
    it('heads the screen with the task, and holds the four section headings in order', () => {
        render(view(makeEditorResult()));

        const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
        expect(headings).toEqual(['New recipe', 'Details', 'Ingredients', 'Steps', 'Photos & publish']);
    });

    it('says where the draft is kept: on this device', () => {
        render(view(makeEditorResult({ saveStatus: { kind: 'keptOnDevice', store: 'disk', awaiting: 'checkpoint' } })));

        expect(screen.getByText('Saved on this device')).toBeTruthy();
    });

    it('× checkpoints the exit, then leaves, without asking', () => {
        const checkpoint = vi.fn();
        const onClose = vi.fn();
        render(view(makeEditorResult({ checkpoint }), { onClose }));

        fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));

        expect(checkpoint).toHaveBeenCalledWith('editorExit');
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('Publish waits while pasted lines are still joining the recipe (§7.5.4), and sends nothing', () => {
        const publish = vi.fn(() => ({ kind: 'send' }) as const);
        render(view(makeEditorResult({ publish }), { pastePending: true }));

        const primary = screen.getByRole('button', { name: 'Publish' });
        fireEvent.click(primary);

        expect(primary.getAttribute('aria-disabled')).toBe('true');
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

            expect(screen.getByRole('heading', { name: '2 ingredients have no food yet' })).toBeTruthy();
            expect(screen.getByText(/milk and bread/u)).toBeTruthy();
            expect(screen.getByText(/7 of 9/u)).toBeTruthy();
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

        it('Choose now publishes nothing and opens the first open line', () => {
            const publish = vi.fn(() => ({ kind: 'send' }) as const);
            const chooseNow = vi.fn();
            render(
                view(makeEditorResult({ publish, values: makeFilledRecipeFormValues({ cuisine: 'Italian' }) }), {
                    openChoices: { facts: FACTS, chooseNow },
                }),
            );

            fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
            fireEvent.click(screen.getByRole('button', { name: 'Choose now' }));

            expect(chooseNow).toHaveBeenCalledTimes(1);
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

    it('Publish goes through the gate with the entry`s uncommitted text', () => {
        const publish = vi.fn(() => ({ kind: 'send' }) as const);
        render(view(makeEditorResult({ publish }), { pendingEntryText: 'salt' }));

        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

        expect(publish).toHaveBeenCalledWith('salt');
    });

    it('a published recipe gets Save changes, disabled with nothing to save', () => {
        render(view(makeEditorResult({ lifecycle: 'published' }), { mode: 'edit' }));

        const button = screen.getByRole('button', { name: 'Save changes' });
        expect(button.getAttribute('aria-disabled')).toBe('true');
    });

    it('an unknown create`s alert offers Check My recipes first, then Save again', () => {
        const onOpenMyRecipes = vi.fn();
        render(view(makeEditorResult({ parked: { failure: 'unknown', kind: 'create' } }), { onOpenMyRecipes }));

        const alert = screen.getByRole('alert');
        const buttons = within(alert).getAllByRole('button');
        expect(buttons.map((button) => button.textContent)).toEqual(['Check My recipes', 'Save again']);

        fireEvent.click(buttons[0]!);
        expect(onOpenMyRecipes).toHaveBeenCalledTimes(1);
    });

    it('a refused write says the changes are kept, with ONE action, Try again', () => {
        const retry = vi.fn();
        render(view(makeEditorResult({ parked: { failure: 'terminal', kind: 'update' }, retry })));

        const alert = screen.getByRole('alert');
        expect(within(alert).getByText(/We couldn't save your latest changes\./)).toBeTruthy();

        const buttons = within(alert).getAllByRole('button');
        expect(buttons.map((button) => button.textContent)).toEqual(['Try again']);

        fireEvent.click(buttons[0]!);
        expect(retry).toHaveBeenCalledTimes(1);
    });

    it('a write that is only retrying shows no alert: the status says it', () => {
        render(view(makeEditorResult({ parked: { failure: 'transient', kind: 'update' } })));

        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows the resume notice for a published recipe`s device changes', () => {
        render(
            view(
                makeEditorResult({
                    lifecycle: 'published',
                    hasUnsavedChanges: true,
                    resume: { savedAt: '2026-10-08T09:00:00.000Z' },
                }),
                { mode: 'edit' },
            ),
        );

        expect(screen.getByText(/You have changes from .* that aren't saved to your recipe\./)).toBeTruthy();
    });

    it('a refused Publish says how many things to fix', () => {
        const values = makeFilledRecipeFormValues({ title: '' });
        render(view(makeEditorResult({ values, publishAttempted: true })));

        // Two places by design (A-010b): the action bar's polite line, and the Ready line in Photos & publish.
        const bar = screen.getByRole('group', { name: 'Recipe actions' }).parentElement;
        expect(within(bar as HTMLElement).getByText('Fix 1 thing to publish')).toBeTruthy();
    });

    // §7.8 and `specSharedSystem.md` §16.3: a refused Publish takes the screen-reader cursor to the first invalid
    // FIELD, and to the section's heading where the refusal names no single field.
    describe('where a refused Publish sends the screen-reader cursor', () => {
        const refusing = (errors: RecipeFormErrors): Partial<UseRecipeEditorResult> => ({
            publish: () => ({ kind: 'refused', errors, section: 'details' }),
        });
        const cursorTargets = (): unknown[] =>
            vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mock.calls.map(([node]) => node);

        /** Report the visible area, as the scroller's layout does on a device. */
        const layOut = (): void => {
            act(() => {
                reveal.host?.onViewportLayout({
                    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 400 } },
                } as LayoutChangeEvent);
            });
        };

        /** Press Publish inside `act`, as the editor's state updates and effects (the cursor move) run within it. */
        const publish = async (): Promise<void> => {
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
                await Promise.resolve();
            });
        };

        it('goes to the title when the title is what was refused', async () => {
            render(
                view(makeEditorResult(refusing({ title: 'titleRequired' })), {
                    sections: {
                        details: <Input id={titleFieldId} label="Title" value="" onChangeText={vi.fn()} />,
                        ingredients: <></>,
                        steps: <></>,
                        photos: <></>,
                    },
                }),
            );
            layOut();

            await publish();

            expect(cursorTargets()).toEqual([screen.getByRole('textbox', { name: 'Title' })]);
        });

        it('goes to the section heading when the refusal names no single field', async () => {
            render(view(makeEditorResult(refusing({ servings: 'servingsPositive' }))));
            layOut();

            await publish();

            expect(cursorTargets()).toEqual([screen.getByRole('heading', { name: 'Details' })]);
        });

        it('goes there again on a second refusal', async () => {
            render(view(makeEditorResult(refusing({ servings: 'servingsPositive' }))));
            layOut();

            await publish();
            await publish();

            expect(cursorTargets()).toHaveLength(2);
        });
    });

    it('a never-published draft`s conflict replaces the form, in the draft`s words', () => {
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

        expect(screen.queryByRole('heading', { name: 'Details' })).toBeNull();
        expect(screen.getByRole('heading', { name: 'This draft changed somewhere else' })).toBeTruthy();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    /**
     * Keyboard open (build spec §7.1): the section bar hides, so the header alone holds the top edge, and comes back
     * when the keyboard closes. The bar is the index's narrow presentation, a button named for the current section.
     */
    it('hides the section bar while the keyboard is open', () => {
        render(view(makeEditorResult()));
        expect(screen.getByRole('button', { name: /^Sections\. Current:/u })).toBeTruthy();
        cleanup();

        keyboard.shown = true;
        render(view(makeEditorResult()));

        expect(screen.queryByRole('button', { name: /^Sections\. Current:/u })).toBeNull();
        expect(screen.getByRole('button', { name: 'Close editor' })).toBeTruthy();
    });

    /**
     * A-006: with the keyboard up the bar is the scroller's last item, not a pinned strip above the keys (§7.1 "the
     * section bar hides and the ActionBar unpins"): about 330 dp is left for the form, and a pinned bar took more.
     */
    it('⛔ unpins the action bar into the scroller while the keyboard is open (phones)', () => {
        render(view(makeEditorResult()));
        expect(barInContent()).toBe(false);
        cleanup();

        keyboard.shown = true;
        render(view(makeEditorResult()));

        expect(barInContent()).toBe(true);
        expect(screen.getAllByRole('group', { name: 'Recipe actions' })).toHaveLength(1);
    });

    /**
     * Designer review 2026-11-11: at the largest text a failed photo's Retry sits below the fold, which is accepted only
     * if scrolling brings it fully above the pinned bar. It does so by construction: the bar is the frame's own row
     * UNDER the scroller, not a layer drawn over it, so the scroller's viewport ends where the bar begins and the content
     * needs no bottom inset. This pins that construction with the real photo manager in the Photos section.
     */
    it('keeps a failed photo’s Retry in the scroller, and the pinned bar a row under it, not over it', () => {
        render(
            view(makeEditorResult(), {
                sections: {
                    details: <></>,
                    ingredients: <></>,
                    steps: <></>,
                    photos: (
                        <RecipePhotoManager
                            photos={[]}
                            onRemovePhoto={vi.fn()}
                            onRetryQueueItem={vi.fn()}
                            queueItems={[
                                makeQueueItem({
                                    fileId: 1,
                                    fileName: 'a.png',
                                    status: 'failed',
                                    retryable: true,
                                    previewUri: 'file:///a.png',
                                }),
                            ]}
                        />
                    ),
                },
            }),
        );

        const retry = screen.getByRole('button', { name: 'Retry upload of a.png' });
        const bar = screen.getByRole('group', { name: 'Recipe actions' });
        let content: HTMLElement | null = screen.getByRole('heading', { name: 'Details' });

        while (content !== null && !content.contains(retry)) {
            content = content.parentElement;
        }

        expect(content).not.toBeNull();
        expect(content?.contains(bar)).toBe(false);
        // Below the scroller in the frame's column, and not lifted over it.
        expect((content?.compareDocumentPosition(bar) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        for (let node: HTMLElement | null = bar; node !== null; node = node.parentElement) {
            expect(getComputedStyle(node).position).not.toBe('absolute');
        }
    });

    it('keeps the action bar pinned on a wide layout with the keyboard open: the rail sits beside the form there', () => {
        win.width = 1100;
        keyboard.shown = true;
        render(view(makeEditorResult()));

        expect(barInContent()).toBe(false);
    });

    /**
     * E1: an ingredient list that opens behind the bar or the keyboard is revealed over the screen's ONE scroller. The
     * scroller mounts after the editor's first render, so the reveal must be handed the scroller the host holds NOW. A
     * reveal handed the first render's empty handle measures nothing and never scrolls: the list opens below the fold.
     */
    it('⛔ hands the field reveal the scroller once it has mounted, the one that holds the sections', () => {
        render(view(makeEditorResult()));

        const scroller = reveal.scroller?.current;

        expect(scroller).toBeInstanceOf(HTMLElement);
        expect((scroller as HTMLElement).contains(screen.getByRole('heading', { name: 'Photos & publish' }))).toBe(
            true,
        );
    });

    it('draws nothing once the editor has handed off', () => {
        const { container } = render(view(makeEditorResult({ state: { status: 'done' } })));

        expect(container.textContent).toBe('');
    });
});

/**
 * Each section tells the leaves inside it whether it is the section the cook is in (`SectionPresenceContext`), so an
 * event that lands in a section the cook is not in is a state, not an interruption (E2). The page opens in Details.
 */
/**
 * A-010b (build spec §7.7 item 3): the Ready line is always in Photos & publish — "Ready to publish." for a recipe
 * Publish would accept, "Fix {n} things to publish" (a button to the first section that needs it) otherwise.
 */
describe('the Ready line in Photos & publish (A-010b)', () => {
    it('says "Ready to publish." for a recipe Publish would accept', () => {
        render(view(makeEditorResult({ values: makeFilledRecipeFormValues() })));

        expect(screen.getByText('Ready to publish.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^Fix / })).toBeNull();
    });

    it('is there before Publish is ever pressed for an empty new recipe: a button saying what to fix', () => {
        render(view(makeEditorResult()));

        expect(screen.getByRole('button', { name: /^Fix \d+ things? to publish$/u })).toBeTruthy();
        expect(screen.queryByText('Ready to publish.')).toBeNull();
    });

    it('shows no line for a published recipe: its primary is Save changes', () => {
        render(
            view(makeEditorResult({ lifecycle: 'published', values: makeFilledRecipeFormValues() }), { mode: 'edit' }),
        );

        expect(screen.queryByText('Ready to publish.')).toBeNull();
        expect(screen.queryByRole('button', { name: /^Fix / })).toBeNull();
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
        render(
            view(makeEditorResult({ values: withUnmatched() }), {
                sections: { details: <></>, ingredients: <></>, steps: <></>, photos: <Text>photos body</Text> },
            }),
        );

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
 * Owner ruling 2026-10-17, "Don't allow users to delete while saving". While a write of the recipe is on the wire the ⋯
 * Discard item, the open confirm's Discard and the resume notice's Discard are all unavailable, each saying why in words a
 * screen reader reads; they work again once the write settles.
 */
describe('Discard while the recipe is saving (owner ruling 2026-10-17)', () => {
    const saving = (over: Parameters<typeof makeEditorResult>[0] = {}) =>
        makeEditorResult({ lifecycle: 'neverPublished', recipeId: 'rec_1', writeInFlight: true, ...over });

    it('⛔ the ⋯ item shows "Saving…" and choosing it opens no confirm', () => {
        const discard = vi.fn();
        render(view(saving({ discard }), { mode: 'edit' }));

        fireEvent.click(screen.getByRole('button', { name: 'More editor actions' }));
        expect(screen.getByRole('menuitem', { name: 'Discard draft' }).textContent).toContain('Saving…');

        fireEvent.click(screen.getByRole('menuitem', { name: 'Discard draft' }));

        expect(screen.queryByRole('alert')).toBeNull();
        expect(discard).not.toHaveBeenCalled();
    });

    it('⛔ the item works again after the write settles', () => {
        const { rerender } = render(view(saving(), { mode: 'edit' }));

        rerender(view(saving({ writeInFlight: false }), { mode: 'edit' }));
        fireEvent.click(screen.getByRole('button', { name: 'More editor actions' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Discard draft' }));

        expect(screen.getByRole('alert')).toBeTruthy();
    });

    it('⛔ a confirm that is already open when the write starts disables its Discard and says why', () => {
        const discard = vi.fn();
        const { rerender } = render(view(saving({ writeInFlight: false, discard }), { mode: 'edit' }));

        fireEvent.click(screen.getByRole('button', { name: 'More editor actions' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Discard draft' }));
        rerender(view(saving({ discard }), { mode: 'edit' }));

        const dialog = screen.getByRole('alert');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

        expect(within(dialog).getByText('Saving…')).toBeTruthy();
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

        fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByText('Saving…')).toBeTruthy();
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

        // The native dialog is announced as an interrupting `alert`, its title a heading (`ConfirmDialog.native`).
        const dialog = screen.getByRole('alert');
        expect(within(dialog).getByRole('heading', { name: 'Discard this draft?' })).toBeTruthy();
        expect(within(dialog).getByText('Discarding…')).toBeTruthy();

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

        const dialog = screen.getByRole('alert');
        expect(within(dialog).getByRole('heading', { name: 'Discard this draft?' })).toBeTruthy();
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
describe('the polite region when a paste settles (native)', () => {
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
 * A finish waiting for its photos (GATE 2026-11-10: the native leaf had no test of it). The screen shows only Photos &
 * publish and its Finish control, with no section index; and it stays drawn after the hand-off while a photo is at risk.
 */
describe('the native editor while a finish waits for its photos', () => {
    const FINISHING = {
        line: 'Recipe saved. Finishing your photo uploads…',
        danger: false,
        actionLabel: 'Finish without the remaining photos',
        onAction: vi.fn(),
        focusRequested: false,
        onFocusRequestHandled: vi.fn(),
    };

    it('shows only Photos & publish and the Finish control, with no section index', () => {
        render(view(makeEditorResult({ state: { status: 'done' } }), { photoFinish: FINISHING }));

        expect(screen.getByRole('heading', { name: 'Photos & publish' })).toBeTruthy();

        for (const hidden of ['Details', 'Ingredients', 'Steps']) {
            expect(screen.queryByRole('heading', { name: hidden })).toBeNull();
        }

        expect(screen.queryByRole('button', { name: /^Sections/u })).toBeNull();
        expect(screen.getByRole('button', { name: 'Finish without the remaining photos' })).toBeTruthy();
        expect(screen.getByText('Recipe saved. Finishing your photo uploads…')).toBeTruthy();
    });

    it('stays drawn after the hand-off while a photo is still at risk', () => {
        render(view(makeEditorResult({ state: { status: 'done' } }), { photosAtRisk: true }));

        expect(screen.getByRole('heading', { name: 'Photos & publish' })).toBeTruthy();
    });
});

/**
 * The one snackbar host draws above what the editor holds at the foot of its screen (designer, 2026-11-17: "Source
 * removed." covered Preview and Save changes). The editor reports how much that is: the pinned bar, and the keyboard's
 * room. react-native-web lays nothing out, so each box's layout is sent by hand.
 */
describe('the foot the editor reports', () => {
    const layOut = (node: Element | null | undefined, height: number): void => {
        const handler: unknown =
            node === null || node === undefined ? undefined : Reflect.get(node, '__reactLayoutHandler');

        if (typeof handler !== 'function') {
            throw new Error('The box carries no layout handler.');
        }

        act(() => {
            Reflect.apply(handler, undefined, [{ nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } }]);
        });
    };

    /** The nearest box above `node` that listens for its layout, `skip` boxes further out. */
    const listening = (node: Element, skip = 0): Element => {
        let box: Element | null = node.parentElement;
        let left = skip;

        while (box !== null) {
            if (Reflect.get(box, '__reactLayoutHandler') !== undefined) {
                if (left === 0) {
                    return box;
                }

                left -= 1;
            }

            box = box.parentElement;
        }

        throw new Error('No box above listens for its layout.');
    };

    const bar = (): Element => listening(screen.getByRole('group', { name: 'Recipe actions' }));
    /** The editor's frame, then the box around it that the keyboard pads. */
    const frame = (): Element => listening(screen.getByRole('button', { name: 'Close editor' }), 1);
    const container = (): Element => listening(frame());

    const mount = (editor: UseRecipeEditorResult = makeEditorResult()) => {
        const report = vi.fn();
        const tree = (of: UseRecipeEditorResult) => (
            <ReportFootHeightContext value={report}>{view(of)}</ReportFootHeightContext>
        );
        const mounted = render(tree(editor));

        return { report, unmount: mounted.unmount };
    };

    it('⛔ is the pinned bar`s height, again when the bar grows', () => {
        const { report } = mount();
        layOut(container(), 760);
        layOut(frame(), 760);
        layOut(bar(), 72);
        expect(report).toHaveBeenLastCalledWith(72);

        // A failure alert or large text makes the bar taller.
        layOut(bar(), 180);
        expect(report).toHaveBeenLastCalledWith(180);
    });

    it('⛔ is the keyboard`s room alone while the bar scrolls with the form', () => {
        keyboard.shown = true;
        const { report } = mount();
        layOut(container(), 760);
        layOut(frame(), 460);
        layOut(bar(), 72);

        expect(report).toHaveBeenLastCalledWith(300);
    });

    it('⛔ is the keyboard`s room and the bar beside the rail, where the bar stays pinned', () => {
        keyboard.shown = true;
        win.width = 1180;
        const { report } = mount();
        layOut(container(), 1100);
        layOut(frame(), 700);
        layOut(bar(), 72);

        expect(report).toHaveBeenLastCalledWith(472);
    });

    it('counts no keyboard before both boxes are measured', () => {
        const { report } = mount();
        layOut(container(), 760);

        expect(report).toHaveBeenLastCalledWith(0);
    });

    it('⛔ is 0 once the editor goes', () => {
        const { report, unmount } = mount();
        layOut(bar(), 72);
        unmount();

        expect(report).toHaveBeenLastCalledWith(0);
    });
});

/** A bar that scrolls with the form cannot be lifted, so the form can scroll it clear of a snackbar instead. */
describe('the end of the form under a snackbar', () => {
    const endPadding = (clearance: number): string => {
        render(<SnackbarClearanceContext value={clearance}>{view(makeEditorResult())}</SnackbarClearanceContext>);
        const heading = screen.getByRole('heading', { name: 'Photos & publish' });
        let box: HTMLElement | null = heading;

        while (box !== null && !box.contains(screen.getByRole('heading', { name: 'Details' }))) {
            box = box.parentElement;
        }

        return box === null ? '' : getComputedStyle(box).paddingBottom;
    };

    it.each([
        ['the bar scrolls and a snackbar shows', true, 64, nativeTokens.spacing[7] + 64 + 16],
        ['the bar scrolls and none shows', true, 0, nativeTokens.spacing[7]],
        ['the bar is pinned, so the snackbar is above it', false, 64, nativeTokens.spacing[7]],
    ])('%s', (_case, keyboardUp, clearance, expected) => {
        keyboard.shown = keyboardUp;

        expect(endPadding(clearance)).toBe(`${String(expected)}px`);
    });

    // The snackbar draws over the form's foot whether the bar is pinned or scrolls, so the field reveal counts it in both.
    it.each([
        ['the bar scrolls and a snackbar shows', true, 64, 64 + 16],
        ['the bar is pinned and a snackbar shows', false, 64, 64 + 16],
        ['none shows', true, 0, 0],
    ])('tells the field reveal what the snackbar covers: %s', (_case, keyboardUp, clearance, expected) => {
        keyboard.shown = keyboardUp;
        render(<SnackbarClearanceContext value={clearance}>{view(makeEditorResult())}</SnackbarClearanceContext>);

        expect(reveal.footCover).toBe(expected);
    });
});
