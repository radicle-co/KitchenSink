import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Button } from '../Button.js';
import { FOCUS_RING_CLASS } from '../../focusRing/focusRingClass.js';
import { PRESS_FILL_CLASS, surfaceToneClass } from '../../surfaceTone/surfaceToneClass.js';
import { surfaceToneOf } from '../../testing/surfaceToneOf.js';
import { buttonSurfaceClass } from '../surfaceClass.js';

/**
 * Button (web) — the design-system labelled action control.
 *
 * These pin the type-level invariants at runtime (the glyph is the Registry's, decorative and never in the accessible
 * name; the label owns the name), that each tier renders exactly the shared surface recipe, and the
 * interaction/disabled/busy behaviour. ⚠️ Slice 2 of the UI overhaul made `icon` a MEANING from `@commise/ui/icon`
 * rather than a caller-drawn element, so these assert the Lucide glyph the button draws (`lucide-plus`).
 */

/** The Registry glyph a button drew, by its Lucide class (`lucide-plus`), or `null` for none. */
const glyphIn = (container: HTMLElement): string | null =>
    [...(container.querySelector('svg.lucide')?.classList ?? [])].find((token) => /^lucide-./u.test(token)) ?? null;

/** A meaning from the icon Registry; its Lucide glyph is `plus`. */
const plusMeaning = 'plus';

describe('Button (web)', () => {
    it('exposes the label as the button accessible name', () => {
        render(
            <Button icon={plusMeaning} onPress={vi.fn()}>
                Save changes
            </Button>,
        );

        expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    });

    it('renders the icon but hides it from the accessibility tree (name is the label alone)', () => {
        const { container } = render(
            <Button icon={plusMeaning} onPress={vi.fn()}>
                Add step
            </Button>,
        );

        // The Registry's glyph for the meaning is present…
        expect(glyphIn(container)).toBe('lucide-plus');
        const icon = container.querySelector('svg.lucide');
        // …but wrapped so it is removed from the accessibility tree — the primitive owns decorativeness,
        // so the caller cannot accidentally leak the glyph into the accessible name.
        expect(icon?.closest('[aria-hidden="true"]')).not.toBeNull();
        // The accessible name is exactly the label, with no icon contribution.
        expect(screen.getByRole('button', { name: 'Add step' })).toBeTruthy();
    });

    it('defaults to type="button" and honours type="submit"', () => {
        const { rerender } = render(
            <Button icon={plusMeaning} onPress={vi.fn()}>
                Add ingredient
            </Button>,
        );
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add ingredient' }).type).toBe('button');

        rerender(
            <Button icon={plusMeaning} type="submit">
                Create recipe
            </Button>,
        );
        expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Create recipe' }).type).toBe('submit');
    });

    it('fires onPress on click', async () => {
        const user = userEvent.setup();
        const onPress = vi.fn();
        render(
            <Button icon={plusMeaning} onPress={onPress}>
                Add step
            </Button>,
        );

        await user.click(screen.getByRole('button', { name: 'Add step' }));
        expect(onPress).toHaveBeenCalledOnce();
    });

    it('does not fire onPress when disabled', async () => {
        const user = userEvent.setup();
        const onPress = vi.fn();
        render(
            <Button icon={plusMeaning} onPress={onPress} disabled>
                Add step
            </Button>,
        );

        const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Add step' });
        expect(button.disabled).toBe(true);
        await user.click(button);
        expect(onPress).not.toHaveBeenCalled();
    });

    // ⛔ REWRITTEN: a busy control used to be natively `disabled`. The control that goes busy is the one the user
    // just pressed, and a real browser drops focus to <body> the moment a focused control becomes disabled
    // (WCAG 2.2 SC 2.4.3) — jsdom does not, which is why this asserts the attributes as well as the press. A busy
    // control stays FOCUSABLE, says it is unavailable (`aria-disabled`) and in flight (`aria-busy`), and still
    // cannot double-fire: the click is cancelled.
    it('⛔ a busy control that is also disabled keeps focus — busy wins, as the control just pressed', () => {
        render(
            <Button icon={plusMeaning} disabled busy>
                Clone
            </Button>,
        );

        const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Clone' });
        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-disabled')).toBe('true');
    });

    it('marks a busy control aria-busy AND aria-disabled, keeps it focusable, and cannot double-fire', async () => {
        const user = userEvent.setup();
        const onPress = vi.fn();
        render(
            <Button icon={plusMeaning} onPress={onPress} busy>
                Create recipe
            </Button>,
        );

        const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Create recipe' });
        expect(button.getAttribute('aria-busy')).toBe('true');
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.disabled).toBe(false);
        await user.click(button);
        expect(onPress).not.toHaveBeenCalled();
    });

    it('⛔ a REFUSED button keeps focus and refuses the press, with no busy claim and no spinner', async () => {
        const user = userEvent.setup();
        const onPress = vi.fn();
        render(
            <Button variant="ghost" icon="search" onPress={onPress} refused disabled>
                Search for a food
            </Button>,
        );

        const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Search for a food' });
        button.focus();
        await user.click(button);

        expect(button.disabled).toBe(false);
        expect(button.getAttribute('aria-disabled')).toBe('true');
        expect(button.hasAttribute('aria-busy')).toBe(false);
        expect(button.querySelector('.animate-spin')).toBeNull();
        expect(document.activeElement).toBe(button);
        expect(onPress).not.toHaveBeenCalled();
    });

    it('⛔ a busy SUBMIT button does not let Enter in a field submit the form a second time', async () => {
        // HTML implicit submission fires a click on the form's default button when Enter is pressed in a field.
        // Native `disabled` used to stop that; the busy click handler must cancel it (`preventDefault`), or a
        // cook pressing Enter twice saves twice.
        const user = userEvent.setup();
        const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
        render(
            <form onSubmit={onSubmit}>
                <label>
                    Title
                    <input />
                </label>
                <Button icon={plusMeaning} type="submit" busy>
                    Save recipe
                </Button>
            </form>,
        );

        await user.type(screen.getByLabelText('Title'), 'Soup{Enter}');

        expect(onSubmit).not.toHaveBeenCalled();
    });

    it('renders a real spinner when busy, swapping the icon slot in place (no layout shift)', () => {
        const { container, rerender } = render(
            <Button icon={plusMeaning} onPress={vi.fn()}>
                Create recipe
            </Button>,
        );
        // Idle: the meaning's glyph is shown, no spinner.
        expect(glyphIn(container)).toBe('lucide-plus');
        expect(container.querySelector('.animate-spin')).toBeNull();

        rerender(
            <Button icon={plusMeaning} onPress={vi.fn()} busy>
                Create recipe
            </Button>,
        );
        // Busy: a real animated spinner takes the icon's place (icon gone → the slot is reused, not added,
        // so the label does not reflow) and the visible label is unchanged.
        expect(container.querySelector('.animate-spin')).not.toBeNull();
        expect(glyphIn(container)).toBeNull();
        expect(screen.getByRole('button', { name: 'Create recipe' })).toBeTruthy();
    });

    /**
     * REWRITTEN for owner ruling B1 (parity item 3): the pointer reset `md:pointer-fine:min-h-0` made a desktop md
     * button 40 px. The 44 px floor now holds at every width, so a desktop cursor gets the same target as a thumb.
     */
    it('keeps its 44px min height at every width, with no pointer or width reset', () => {
        const { container } = render(<Button icon={plusMeaning}>Save</Button>);
        const classes = (container.querySelector('button')?.className ?? '').split(/\s+/u);

        expect(classes).toContain('min-h-11');
        expect(classes.filter((token) => /min-h-0$/u.test(token))).toEqual([]);
    });

    it('presses to the surface’s press fill (--cm-press), never to a fixed colour', () => {
        render(<Button variant="quiet">Try again</Button>);
        const classes = screen.getByRole('button', { name: 'Try again' }).className.split(/\s+/u);

        expect(classes).toEqual(expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')));
        expect(classes).not.toContain('active:bg-surface-muted');
        expect(classes).not.toContain('active:bg-line-divider');
    });

    it('rings its focus in the surface it sits on, from the one recipe', () => {
        render(<Button icon={plusMeaning}>Save</Button>);
        const classes = screen.getByRole('button', { name: 'Save' }).className.split(/\s+/u);

        expect(classes).toEqual(expect.arrayContaining(FOCUS_RING_CLASS.offset.split(' ')));
    });

    it('adopts the PressScale primitive so it scales on press (motion-safe)', () => {
        const { container } = render(<Button icon={plusMeaning}>Save</Button>);
        // The button is wrapped by PressScale — the OUTERMOST element is an ancestor span carrying the
        // motion-safe press-scale utility (suppressed under reduce-motion), and the <button> lives inside.
        const wrapper = container.firstElementChild;
        expect(wrapper?.tagName).toBe('SPAN');
        expect(wrapper?.className).toContain('motion-safe:not-has-aria-disabled:active:scale-[0.98]');
        expect(wrapper?.querySelector('button')).not.toBeNull();
    });

    it('renders EXACTLY the shared buttonSurfaceClass recipe for every tier and size, so a link cannot drift', () => {
        // The helper is what non-<button> controls (navigation links, Radix slots) apply. Pinning equality here means a
        // change to the Button surface is impossible to make in one place only.
        for (const size of ['lg', 'md', 'sm'] as const) {
            for (const variant of ['primary', 'secondary'] as const) {
                const { container, unmount } = render(
                    <Button icon={plusMeaning} variant={variant} size={size}>
                        Tier
                    </Button>,
                );

                expect(container.querySelector('button')?.className).toBe(buttonSurfaceClass(variant, { size }));
                unmount();
            }

            const ghost = render(
                <Button variant="ghost" size={size}>
                    Tier
                </Button>,
            );
            expect(ghost.container.querySelector('button')?.className).toBe(buttonSurfaceClass('ghost', { size }));
            ghost.unmount();

            for (const tone of ['inline', 'confirm'] as const) {
                const { container, unmount } = render(
                    <Button icon="trash" variant="destructive" tone={tone} size={size}>
                        Tier
                    </Button>,
                );

                expect(container.querySelector('button')?.className).toBe(
                    buttonSurfaceClass('destructive', { size, tone }),
                );
                unmount();
            }
        }
    });

    it('defaults to the primary tier at md', () => {
        const { container } = render(<Button icon={plusMeaning}>Default</Button>);

        expect(container.querySelector('button')?.className).toBe(buttonSurfaceClass('primary'));
    });

    it('defaults a destructive button to its inline tone', () => {
        const { container } = render(
            <Button icon="trash" variant="destructive">
                Delete
            </Button>,
        );

        expect(container.querySelector('button')?.className).toBe(
            buttonSurfaceClass('destructive', { tone: 'inline' }),
        );
    });

    it('lets a ghost button have no glyph at all, and still be a named button', () => {
        const { container } = render(<Button variant="ghost">Show all</Button>);

        expect(glyphIn(container)).toBeNull();
        expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
        expect(screen.getByRole('button', { name: 'Show all' })).toBeTruthy();
    });

    it('lets a secondary button have no glyph, keeping its surface, and still be a named button', () => {
        const { container } = render(<Button variant="secondary">Keep editing</Button>);

        expect(glyphIn(container)).toBeNull();
        expect(screen.getByRole('button', { name: 'Keep editing' })).toBeTruthy();
    });

    it('draws a ghost button’s glyph when it is given one', () => {
        const { container } = render(
            <Button variant="ghost" icon="x">
                Clear
            </Button>,
        );

        expect(glyphIn(container)).toBe('lucide-x');
    });

    it('shows the spinner on a busy ghost button that has no glyph', () => {
        const { container } = render(
            <Button variant="ghost" busy>
                Load more
            </Button>,
        );

        expect(container.querySelector('.animate-spin')).not.toBeNull();
    });

    describe('the quiet tier', () => {
        /** The tokens a control paints at rest: every class with no state or breakpoint prefix. */
        const restingTokens = (element: Element | null): string[] =>
            (element?.className ?? '').split(/\s+/u).filter((token) => !token.includes(':'));

        it('is a named button that wears exactly the shared quiet surface', () => {
            render(<Button variant="quiet">Keep as written</Button>);

            const button = screen.getByRole('button', { name: 'Keep as written' });
            expect(button.className).toBe(buttonSurfaceClass('quiet'));
        });

        // ⚠️ REWRITTEN (`componentFixes.md` §1): the label was `inkMuted`, so a Try again receded; it is `ink` now. The
        // fill stays absent, because a tonal fill now marks a chip (§4).
        it('is text only in the ink role: no fill, no edge and no shadow at rest', () => {
            render(<Button variant="quiet">Keep as written</Button>);

            const resting = restingTokens(screen.getByRole('button', { name: 'Keep as written' }));
            expect(resting).toContain('text-ink');
            expect(resting).not.toContain('text-ink-muted');
            expect(resting.filter((token) => /^(bg|border|from|shadow)(-|$)/u.test(token))).toEqual([]);
        });

        it('keeps the 44 px target', () => {
            render(<Button variant="quiet">Keep as written</Button>);

            expect(restingTokens(screen.getByRole('button', { name: 'Keep as written' }))).toContain('min-h-11');
        });

        it('draws the standard focus ring, the same as every other tier', () => {
            render(<Button variant="quiet">Keep as written</Button>);

            const classes = screen.getByRole('button', { name: 'Keep as written' }).className.split(/\s+/u);
            expect(classes).toEqual(
                expect.arrayContaining([
                    'focus-visible:outline-none',
                    'focus-visible:ring-2',
                    'focus-visible:ring-(--cm-ring,var(--color-focus-ring))',
                    'focus-visible:ring-offset-2',
                ]),
            );
        });

        it('rings in the tone of the surface it sits on: inverse-action on an inverse one, focus-ring on a paper one nested in it', () => {
            render(
                <div className={surfaceToneClass('inverse')}>
                    <Button variant="quiet">On inverse</Button>
                    <div className={surfaceToneClass('paper')}>
                        <Button variant="quiet">On paper</Button>
                    </div>
                </div>,
            );

            const ringOf = (name: string): string | undefined => {
                const button = screen.getByRole('button', { name });

                expect(button.className).toContain('focus-visible:ring-(--cm-ring,var(--color-focus-ring))');
                expect(button.className.split(/\s+/u)).toEqual(
                    expect.arrayContaining(PRESS_FILL_CLASS.pointer.split(' ')),
                );

                return /\[--cm-ring:([^\]]+)\]/u.exec(surfaceToneClass(surfaceToneOf(button)))?.[1];
            };

            expect(ringOf('On inverse')).toBe('var(--color-inverse-action)');
            expect(ringOf('On paper')).toBe('var(--color-focus-ring)');
        });

        it('may carry a decorative glyph, and the label alone stays the name', () => {
            const { container } = render(
                <Button variant="quiet" icon="x">
                    Keep as written
                </Button>,
            );

            expect(glyphIn(container)).toBe('lucide-x');
            expect(container.querySelector('svg.lucide')?.closest('[aria-hidden="true"]')).not.toBeNull();
            expect(screen.getByRole('button', { name: 'Keep as written' })).toBeTruthy();
        });

        it('draws its glyph in actionText while the label stays ink; no other tier recolours its glyph', () => {
            const { container, rerender } = render(
                <Button variant="quiet" icon="refreshCw">
                    Try again
                </Button>,
            );
            const slot = (): Element | null =>
                container.querySelector('svg.lucide')?.closest('span[aria-hidden="true"]') ?? null;

            expect(slot()?.className).toContain('text-action-text');
            expect(screen.getByRole('button', { name: 'Try again' }).className).toContain('text-ink');

            rerender(
                <Button variant="secondary" icon="refreshCw">
                    Try again
                </Button>,
            );
            expect(slot()?.className ?? '').not.toContain('text-action-text');
        });

        it('keeps the SAME element and its focus while busy, with the spinner in the actionText slot', () => {
            const { container, rerender } = render(
                <Button variant="quiet" icon="refreshCw">
                    Try again
                </Button>,
            );
            const button = screen.getByRole('button', { name: 'Try again' });
            button.focus();

            rerender(
                <Button variant="quiet" icon="refreshCw" busy>
                    Try again
                </Button>,
            );

            expect(screen.getByRole('button', { name: 'Try again' })).toBe(button);
            expect(document.activeElement).toBe(button);
            expect(button.getAttribute('aria-busy')).toBe('true');
            expect(container.querySelector('.animate-spin')?.closest('span[aria-hidden="true"]')?.className).toContain(
                'text-action-text',
            );
        });

        it('fires onPress on click', async () => {
            const user = userEvent.setup();
            const onPress = vi.fn();
            render(
                <Button variant="quiet" onPress={onPress}>
                    Keep as written
                </Button>,
            );

            await user.click(screen.getByRole('button', { name: 'Keep as written' }));
            expect(onPress).toHaveBeenCalledOnce();
        });
    });

    /**
     * A surfaced secondary button whose glyph takes the action colour (`glyphTone="action"`): the cue a step-forward
     * control carries while its label stays `ink` on `paper`. Additive: the default stays the label's colour.
     */
    describe('the secondary action glyph', () => {
        const slot = (container: HTMLElement): Element | null =>
            container.querySelector('svg.lucide, .animate-spin')?.closest('span[aria-hidden="true"]') ?? null;

        it('draws the glyph in actionText while the label stays ink on the unchanged secondary surface', () => {
            const { container } = render(
                <Button variant="secondary" icon="chevronRight" glyphTone="action" iconPlacement="end">
                    Next step
                </Button>,
            );

            expect(slot(container)?.className).toContain('text-action-text');
            expect(screen.getByRole('button', { name: 'Next step' }).className).toBe(buttonSurfaceClass('secondary'));
        });

        it('keeps the label colour when glyphTone is absent or label, so no existing caller changes', () => {
            for (const glyphTone of [undefined, 'label'] as const) {
                const { container, unmount } = render(
                    <Button variant="secondary" icon="chevronLeft" glyphTone={glyphTone}>
                        Back
                    </Button>,
                );

                expect(slot(container)?.className, String(glyphTone)).toBe('inline-flex shrink-0 items-center');
                unmount();
            }
        });

        it('draws the busy spinner in the same actionText tone as the glyph', () => {
            const { container } = render(
                <Button variant="secondary" icon="chevronRight" glyphTone="action" busy>
                    Next step
                </Button>,
            );

            expect(container.querySelector('.animate-spin')).not.toBeNull();
            expect(slot(container)?.className).toContain('text-action-text');
        });

        it('shows no action cue while disabled or refused: the glyph takes the label colour', () => {
            for (const state of [{ disabled: true }, { refused: true }]) {
                const { container, unmount } = render(
                    <Button variant="secondary" icon="chevronRight" glyphTone="action" {...state}>
                        Next step
                    </Button>,
                );

                const glyph = slot(container);

                // The slot must exist, or a missing glyph would pass this test.
                expect(glyph, JSON.stringify(state)).not.toBeNull();
                expect(glyph?.className, JSON.stringify(state)).not.toContain('text-action-text');
                unmount();
            }
        });
    });

    describe('description', () => {
        it('is described by the reason it was given, which stays out of the accessible name', () => {
            render(
                <Button variant="quiet" icon="refreshCw" description="We couldn’t load this recipe.">
                    Try again
                </Button>,
            );

            const button = screen.getByRole('button', { name: 'Try again' });
            const describedBy = button.getAttribute('aria-describedby');

            expect(describedBy).not.toBeNull();
            expect(document.getElementById(describedBy ?? '')?.textContent).toBe('We couldn’t load this recipe.');
            // The reason sits OUTSIDE the button: inside it, it would be part of the name.
            expect(button.contains(document.getElementById(describedBy ?? ''))).toBe(false);
        });

        it('states no description, and no describedby, when none is given', () => {
            render(<Button variant="quiet">Try again</Button>);

            expect(screen.getByRole('button', { name: 'Try again' }).hasAttribute('aria-describedby')).toBe(false);
        });
    });

    it('draws its glyph at the 20px inline size, in the colour of its label', () => {
        const { container } = render(<Button icon={plusMeaning}>Add</Button>);
        const svg = container.querySelector('svg.lucide');

        expect(svg?.getAttribute('width')).toBe('20');
        expect(svg?.getAttribute('stroke')).toBe('currentColor');
    });
});

/**
 * `width` (R9, `docs/design/rowEditorOpenDecisions.md`). jsdom has no layout, so these pin the class contract; the
 * measured widths are `variantSurfaceReflow.spec.ts`'s and `recipeFilterSheet.spec.ts`'s.
 */
describe('Button (web) — width', () => {
    const tokensOf = (element: Element | null | undefined): string[] => (element?.className ?? '').split(/\s+/u);

    it('hugs its content when no width is given: the inline wrapper, and no width on the button', () => {
        const { container } = render(<Button icon={plusMeaning}>Save</Button>);

        expect(tokensOf(container.firstElementChild)).toContain('inline-flex');
        expect(tokensOf(container.firstElementChild)).not.toContain('self-stretch');
        expect(tokensOf(container.querySelector('button'))).not.toContain('w-full');
    });

    it('fills its slot under fill: the wrapper stretches and the button takes its whole width, label centred', () => {
        const { container } = render(
            <Button icon={plusMeaning} variant="secondary" width="fill">
                Back to recipes
            </Button>,
        );

        const wrapper = tokensOf(container.firstElementChild);
        expect(wrapper).toEqual(expect.arrayContaining(['flex', 'self-stretch']));
        expect(wrapper).not.toContain('inline-flex');

        const button = tokensOf(screen.getByRole('button', { name: 'Back to recipes' }));
        // The tier's surface is untouched; only the width is added.
        expect(button).toEqual(expect.arrayContaining([...buttonSurfaceClass('secondary').split(' '), 'w-full']));
        expect(button).toContain('justify-center');
    });
});

describe('Button (web) — a focus request', () => {
    const requested = (focusRequested: boolean, onFocusRequestHandled = vi.fn()) => (
        <div>
            <Button icon="plus" focusRequested={focusRequested} onFocusRequestHandled={onFocusRequestHandled}>
                Add ingredient
            </Button>
            <button type="button">Elsewhere</button>
        </div>
    );

    it('moves focus to the button and acknowledges, once', () => {
        const handled = vi.fn();
        const { rerender } = render(requested(false, handled));

        expect(document.activeElement).toBe(document.body);

        rerender(requested(true, handled));
        rerender(requested(true, handled));

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add ingredient' }));
        expect(handled).toHaveBeenCalledTimes(1);
    });

    it('takes a request it mounts with', () => {
        const handled = vi.fn();

        render(requested(true, handled));

        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add ingredient' }));
        expect(handled).toHaveBeenCalledTimes(1);
    });
});

describe('Button (web) — iconPlacement (A-018)', () => {
    it('draws the glyph BEFORE the label by default', () => {
        render(
            <Button variant="ghost" icon="chevronDown">
                Sort
            </Button>,
        );
        const button = screen.getByRole('button', { name: 'Sort' });

        expect(button.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
        expect(button.lastElementChild?.textContent).toBe('Sort');
    });

    it('draws the glyph AFTER the label with iconPlacement="end", still decorative', () => {
        render(
            <Button variant="ghost" icon="chevronDown" iconPlacement="end">
                Sort
            </Button>,
        );
        const button = screen.getByRole('button', { name: 'Sort' });

        expect(button.firstElementChild?.textContent).toBe('Sort');
        expect(button.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
        expect(button.lastElementChild?.querySelector('svg.lucide')).not.toBeNull();
    });
});

/**
 * ADDED for the visible "See why" disclosure: a button may state that it opens a region (`expanded`), which is a claim
 * about the control, so it is `aria-expanded` and absent unless stated (`false` is COLLAPSED; absent is "not a
 * disclosure").
 */
describe('Button (web) — expanded', () => {
    it('states aria-expanded true and false for a disclosure', () => {
        const { rerender } = render(
            <Button variant="ghost" expanded={false} onPress={vi.fn()}>
                See why
            </Button>,
        );

        expect(screen.getByRole('button', { name: 'See why' }).getAttribute('aria-expanded')).toBe('false');

        rerender(
            <Button variant="ghost" expanded onPress={vi.fn()}>
                See why
            </Button>,
        );

        expect(screen.getByRole('button', { name: 'See why' }).getAttribute('aria-expanded')).toBe('true');
    });

    it('says nothing about expansion when not a disclosure', () => {
        render(
            <Button variant="ghost" onPress={vi.fn()}>
                See why
            </Button>,
        );

        expect(screen.getByRole('button', { name: 'See why' }).hasAttribute('aria-expanded')).toBe(false);
    });
});

/**
 * The glyph of a labelled button is part of its label, so it is in `rem` and follows the browser text size. 1 rem
 * is 16 px at 1x, so a 20 px glyph is the 20 px it was. jsdom resolves no `rem`, so these pin the declared size.
 */
describe('Button (web) glyph follows its label', () => {
    it.each(['start', 'end'] as const)('draws its %s glyph in rem, not a fixed 20 px', (iconPlacement) => {
        const { container } = render(
            <Button icon="plus" iconPlacement={iconPlacement}>
                Add
            </Button>,
        );
        const svg = container.querySelector<SVGElement>('svg.lucide');

        expect(svg?.style.width).toBe('1.25rem');
        expect(svg?.style.height).toBe('1.25rem');
    });
});

describe('Button (web) — a sign with no words', () => {
    it('draws only its glyph, so no gap stands beside it', () => {
        render(
            <Button icon="plus" accessibilityLabel="Add">
                {null}
            </Button>,
        );

        expect(screen.getByRole('button', { name: 'Add' }).children).toHaveLength(1);
    });
});

describe('Button (web) — a primary whose sign has no room', () => {
    it('draws its words alone where the caller says so', () => {
        render(<Button icon={null}>Next step</Button>);

        const button = screen.getByRole('button', { name: 'Next step' });

        expect(button.children).toHaveLength(1);
        expect(button.querySelector('svg')).toBeNull();
    });
});

describe('a button with no words (web)', () => {
    it('takes the square class, and one with words does not', () => {
        render(
            <>
                <Button variant="soft" size="lgSnug" icon="x" accessibilityLabel="Exit">
                    {null}
                </Button>
                <Button variant="soft" size="lgSnug" icon="x">
                    Exit cooking
                </Button>
            </>,
        );

        expect(screen.getByRole('button', { name: 'Exit' }).className).toContain('px-0!');
        expect(screen.getByRole('button', { name: 'Exit cooking' }).className).not.toContain('px-0!');
    });
});
