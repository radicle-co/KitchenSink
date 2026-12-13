import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Chip } from '../Chip.js';
import { buttonSurfaceClass } from '../../button/surfaceClass.js';
import { CHIP_REST_FILL_CLASS, PRESS_FILL_CLASS } from '../../surfaceTone/surfaceToneClass.js';
import { ChipRow } from '../ChipRow.js';
import { chipClass, chipRowClass, SCROLL_BOX_CLASS } from '../chipClass.js';
import type { ChipOption } from '../props.js';

/**
 * Chip and ChipRow (web) — `docs/design/uiOverhaul/buildSpec.md` §1.10/§1.11 and `componentFixes.md` §4 (owner ruling
 * 2026-10-26: buttons stay pills, so a chip is told apart by fill, height and type, not by shape). The state matrix: a
 * 32 px pill on `surfaceMuted` with no visible edge and an `ink` caption (14/500) label at rest, an ink wash on hover
 * and press, and when selected the `selectedFill` tint,
 * a 1.5 px `selectedEdge`, an `actionText` label AND a 16 px check before it — so selection never rests on colour alone
 * (SC 1.4.1). jsdom lays nothing out, so the state matrix is pinned on the class contract.
 */

afterEach(cleanup);

const tokensOf = (element: Element): readonly string[] => element.className.split(/\s+/u);

/** The Lucide glyph drawn inside an element, or `null`. */
const glyphIn = (element: Element): string | null =>
    [...(element.querySelector('svg.lucide')?.classList ?? [])].find((token) => /^lucide-./u.test(token)) ?? null;

describe('Chip (web) — filter', () => {
    it('is a toggle button whose pressed state follows selected', () => {
        const { rerender } = render(<Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />);

        expect(screen.getByRole('button', { name: 'Vegan' }).getAttribute('aria-pressed')).toBe('false');

        rerender(<Chip kind="filter" label="Vegan" selected onPress={vi.fn()} />);

        expect(screen.getByRole('button', { name: 'Vegan' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('calls onPress when pressed', async () => {
        const user = userEvent.setup();
        const onPress = vi.fn();
        render(<Chip kind="filter" label="Vegan" selected={false} onPress={onPress} />);

        await user.click(screen.getByRole('button', { name: 'Vegan' }));

        expect(onPress).toHaveBeenCalledOnce();
    });

    it('rests on its surface’s chip fill (surfaceMuted by default) with no visible edge and an ink caption label, and presses to that fill’s row', () => {
        render(<Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />);

        const tokens = tokensOf(screen.getByRole('button', { name: 'Vegan' }));

        expect(tokens).toEqual(
            expect.arrayContaining([
                ...CHIP_REST_FILL_CLASS.split(' '),
                'border-transparent',
                'text-ink',
                'text-caption',
                ...PRESS_FILL_CLASS.chip.split(' '),
                'rounded-full',
                'min-h-8',
                'focus-visible:ring-(--cm-ring,var(--color-focus-ring))',
                'disabled:opacity-40',
            ]),
        );
        expect(tokens).not.toContain('bg-paper');
        expect(tokens).not.toContain('bg-surface-muted');
        expect(tokens).not.toContain('hover:bg-line-divider');
        expect(tokens).not.toContain('border-line-control');
        expect(tokens).not.toContain('min-h-9');
        // The label is the caption role (14/500), never the 14/600 `label` role a button sets.
        expect(tokens).not.toContain('text-label');
    });

    // Parity item 10 (`componentFixes` §6): a 1 px edge at rest and 1.5 px selected made a chip grow when it was selected.
    // The edge is 1.5 px in BOTH states (transparent at rest), so selecting changes colour, never size. The 16 px check
    // may widen the chip (that change is where the cook just tapped); the edge may not.
    it('holds the same 1.5 px edge at rest (transparent) and selected, so the edge never moves layout', () => {
        const rest = chipClass(false).split(/\s+/u);
        const selected = chipClass(true).split(/\s+/u);

        expect(rest).toContain('border-[1.5px]');
        expect(rest).toContain('border-transparent');
        expect(rest).not.toContain('border');
        expect(selected).toContain('border-[1.5px]');
        expect(selected).toContain('border-selected-edge');
    });

    it('gives a selected chip a hover and press edge of 2 px selectedEdge, its padding giving the half pixel back', () => {
        const selected = chipClass(true).split(/\s+/u);

        expect(selected).toEqual(
            expect.arrayContaining(['hover:border-2', 'active:border-2', 'hover:px-[calc(var(--spacing)*3_-_0.5px)]']),
        );
        expect(selected).toContain('active:px-[calc(var(--spacing)*3_-_0.5px)]');
        // A resting chip's own press is the lineDivider fill: it never takes the selected edge.
        expect(
            chipClass(false)
                .split(/\s+/u)
                .filter((token) => token.includes('border-2')),
        ).toEqual([]);
    });

    it('⛔ cannot be mistaken for a secondary button: they share neither a fill nor an edge at rest', () => {
        const fillAndEdge = (className: string): readonly string[] =>
            className.split(/\s+/u).filter((token) => /^(bg|border)-/u.test(token));

        const chip = fillAndEdge(chipClass(false));
        const secondary = fillAndEdge(buttonSurfaceClass('secondary'));

        expect(chip.length).toBeGreaterThan(0);
        expect(secondary.length).toBeGreaterThan(0);
        expect(chip.filter((token) => secondary.includes(token))).toEqual([]);
    });

    it('shows selection by tint, a 1.5 px edge, the actionText label AND a check — never colour alone', () => {
        render(<Chip kind="filter" label="Vegan" selected onPress={vi.fn()} />);

        const chip = screen.getByRole('button', { name: 'Vegan' });

        expect(tokensOf(chip)).toEqual(
            expect.arrayContaining(['bg-selected-fill', 'border-[1.5px]', 'border-selected-edge', 'text-action-text']),
        );
        expect(tokensOf(chip)).not.toContain('bg-paper');
        expect(glyphIn(chip)).toBe('lucide-check');
        expect(chip.querySelector('svg.lucide')?.getAttribute('width')).toBe('16');
    });

    it('draws no check while unselected', () => {
        render(<Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />);

        expect(glyphIn(screen.getByRole('button', { name: 'Vegan' }))).toBeNull();
    });

    // ⚠️ REWRITTEN: the pill is 32 px (it was 36), so the overlay now reaches 8 px past the padding box. It is placed from
    // inside the edge, so a selected chip's 1.5 px edge leaves 32 - 3 + 16 = 45 px, and an unselected 1 px edge 46 px;
    // at the old 6 px a selected chip would hit only 41. `recipeHomeResponsive.spec.ts`'s tap band is the real proof;
    // jsdom lays nothing out, so this only pins the recipe.
    it('keeps a 44px hit area on a coarse pointer around its 32px pill', () => {
        render(<Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />);

        expect(tokensOf(screen.getByRole('button', { name: 'Vegan' }))).toEqual(
            expect.arrayContaining([
                'relative',
                "before:content-['']",
                'before:absolute',
                'pointer-coarse:before:-inset-y-2',
            ]),
        );
    });

    it('shows a count after the label in tabular inkMuted digits, inside the accessible name', () => {
        render(<Chip kind="filter" label="Vegan" selected={false} count={12} onPress={vi.fn()} />);

        const count = screen.getByText('12');

        expect(tokensOf(count)).toEqual(expect.arrayContaining(['tabular-nums', 'text-ink-muted']));
        expect(screen.getByRole('button', { name: 'Vegan 12' })).toBeTruthy();
    });

    it('truncates a label over 24 characters, keeping the full label as its name', () => {
        const long = 'Gluten-free and dairy-free options';
        render(<Chip kind="filter" label={long} selected={false} onPress={vi.fn()} />);

        const chip = screen.getByRole('button', { name: long });

        expect(within(chip).getByText('Gluten-free and dairy-f…')).toBeTruthy();
    });

    it('cuts at the 24-character boundary: 24 whole, 25 to 23 plus an ellipsis, each named in full', () => {
        const exact = 'a'.repeat(24);
        const over = 'b'.repeat(25);
        const veryLong = 'c'.repeat(100);
        render(
            <>
                <Chip kind="filter" label={exact} selected={false} onPress={vi.fn()} />
                <Chip kind="filter" label={over} selected={false} onPress={vi.fn()} />
                <Chip kind="filter" label={veryLong} selected onPress={vi.fn()} />
            </>,
        );

        expect(within(screen.getByRole('button', { name: exact })).getByText(exact)).toBeTruthy();
        expect(within(screen.getByRole('button', { name: over })).getByText(`${'b'.repeat(23)}…`)).toBeTruthy();

        const longest = screen.getByRole('button', { name: veryLong });

        expect(within(longest).getByText(`${'c'.repeat(23)}…`)).toBeTruthy();
        expect(longest.getAttribute('aria-pressed')).toBe('true');
    });

    it('names a long chip in full with its count after it', () => {
        const long = 'd'.repeat(100);
        render(<Chip kind="filter" label={long} selected={false} count={3} onPress={vi.fn()} />);

        expect(screen.getByRole('button', { name: `${long} 3` })).toBeTruthy();
    });

    it('never outgrows its row and clamps the label to two lines (320 px at font scale 2)', () => {
        render(<Chip kind="filter" label={'e'.repeat(100)} selected={false} onPress={vi.fn()} />);

        const chip = screen.getByRole('button');
        const label = within(chip).getByText(`${'e'.repeat(23)}…`);

        expect(tokensOf(chip)).toContain('max-w-full');
        expect(tokensOf(label)).toEqual(expect.arrayContaining(['line-clamp-2', '[overflow-wrap:anywhere]']));
        expect(tokensOf(chip)).not.toContain('whitespace-nowrap');
    });
});

describe('Chip (web) — input', () => {
    it('is a button named by its remove label, with a trailing x and no pressed state', () => {
        render(<Chip kind="input" label="Vegan" removeLabel="Remove Vegan" onRemove={vi.fn()} />);

        const chip = screen.getByRole('button', { name: 'Remove Vegan' });

        expect(chip.hasAttribute('aria-pressed')).toBe(false);
        expect(glyphIn(chip)).toBe('lucide-x');
        expect(within(chip).getByText('Vegan')).toBeTruthy();
    });

    it('removes itself when pressed', async () => {
        const user = userEvent.setup();
        const onRemove = vi.fn();
        render(<Chip kind="input" label="Vegan" removeLabel="Remove Vegan" onRemove={onRemove} />);

        await user.click(screen.getByRole('button', { name: 'Remove Vegan' }));

        expect(onRemove).toHaveBeenCalledOnce();
    });
});

const DIFFICULTY: readonly ChipOption[] = [
    { value: 'easy', label: 'Easy' },
    { value: 'medium', label: 'Medium' },
    { value: 'hard', label: 'Hard' },
];

/** A choice row that holds its own value, as a screen does. */
function Choice({
    clearable = false,
    initial = null,
}: {
    readonly clearable?: boolean;
    readonly initial?: string | null;
}) {
    const [value, setValue] = useState<string | null>(initial);

    return (
        <ChipRow
            mode="choice"
            label="Difficulty"
            overflow="wrap"
            options={DIFFICULTY}
            value={value}
            onChange={setValue}
            clearable={clearable}
        />
    );
}

describe('ChipRow (web) — choice', () => {
    it('is a radio group named by its label, one radio per option', () => {
        render(<Choice />);

        const group = screen.getByRole('radiogroup', { name: 'Difficulty' });

        expect(
            within(group)
                .getAllByRole('radio')
                .map((radio) => radio.textContent),
        ).toEqual(['Easy', 'Medium', 'Hard']);
    });

    it('checks the chosen option, and shows it as a selected chip with a check', () => {
        render(<Choice initial="medium" />);

        const medium = screen.getByRole('radio', { name: 'Medium' });

        expect(medium.getAttribute('aria-checked')).toBe('true');
        expect(screen.getByRole('radio', { name: 'Easy' }).getAttribute('aria-checked')).toBe('false');
        expect(tokensOf(medium)).toContain('bg-selected-fill');
        expect(glyphIn(medium)).toBe('lucide-check');
    });

    it('chooses an option on click', async () => {
        const user = userEvent.setup();
        render(<Choice />);

        await user.click(screen.getByRole('radio', { name: 'Hard' }));

        expect(screen.getByRole('radio', { name: 'Hard' }).getAttribute('aria-checked')).toBe('true');
    });

    it('moves the choice with the arrow keys', async () => {
        const user = userEvent.setup();
        render(<Choice initial="easy" />);

        await user.click(screen.getByRole('radio', { name: 'Easy' }));
        // Held, not tapped: Radix moves focus on a timeout and chooses the focused radio only while an arrow key is
        // down, and a tap's keyup would land before the timeout under user-event's zero delay.
        await user.keyboard('{ArrowRight>}');
        await waitFor(() =>
            expect(screen.getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('true'),
        );
        await user.keyboard('{/ArrowRight}');

        expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Medium' }));
    });

    it('keeps a choice when its option is pressed again, unless the row is clearable', async () => {
        const user = userEvent.setup();
        render(<Choice initial="easy" />);

        await user.click(screen.getByRole('radio', { name: 'Easy' }));

        expect(screen.getByRole('radio', { name: 'Easy' }).getAttribute('aria-checked')).toBe('true');
    });

    it('clears a clearable row’s choice when its option is pressed again', async () => {
        const user = userEvent.setup();
        render(<Choice clearable initial="easy" />);

        await user.click(screen.getByRole('radio', { name: 'Easy' }));

        expect(screen.getAllByRole('radio').every((radio) => radio.getAttribute('aria-checked') === 'false')).toBe(
            true,
        );
    });

    it('moves a clearable row’s choice with the arrow keys too', async () => {
        const user = userEvent.setup();
        render(<Choice clearable initial="easy" />);

        screen.getByRole('radio', { name: 'Easy' }).focus();
        await user.keyboard('{ArrowRight}{Enter}');

        expect(screen.getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('true');
    });

    // ⚠️ The blueprint expected `aria-pressed` here. Radix's single ToggleGroup renders a `radiogroup` of `radio`s with
    // `aria-checked` — a radio that can be cleared — and this pins what it really emits.
    it('names a clearable row as a radio group too (Radix ToggleGroup single), not as pressed buttons', () => {
        render(<Choice clearable />);

        const group = screen.getByRole('radiogroup', { name: 'Difficulty' });

        expect(within(group).getAllByRole('radio')).toHaveLength(3);
        expect(within(group).queryAllByRole('button')).toHaveLength(0);
    });
});

describe('ChipRow (web) — filter and input', () => {
    it('is a group named by its label, holding the chips it is given', () => {
        render(
            <ChipRow mode="filter" label="Diet" overflow="wrap">
                <Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />
                <Chip kind="filter" label="Halal" selected onPress={vi.fn()} />
            </ChipRow>,
        );

        const group = screen.getByRole('group', { name: 'Diet' });

        expect(within(group).getAllByRole('button')).toHaveLength(2);
    });

    /**
     * ⚠️ REWRITTEN for the scroll hint. The row used to BE the scroller (overflow, snapping and a static end mask on its own
     * classes). It now sits in the design-system `HorizontalScroller`, which owns overflow, snapping, the hidden scrollbar,
     * the tracking fade and the chevron; the row keeps its single line, gap and trailing room.
     */
    it('lays its chips on one line inside a HorizontalScroller that snaps to them, with trailing room', () => {
        render(
            <ChipRow mode="input" label="Applied filters" overflow="scroll">
                <Chip kind="input" label="Vegan" removeLabel="Remove Vegan" onRemove={vi.fn()} />
            </ChipRow>,
        );

        const group = screen.getByRole('group', { name: 'Applied filters' });
        const scroller = group.closest('[class*="overflow-x-auto"]') as HTMLElement;

        expect(tokensOf(group)).toEqual(expect.arrayContaining(['flex-nowrap', 'pe-4']));
        expect(tokensOf(group)).not.toContain('overflow-x-auto');
        expect(tokensOf(scroller)).toEqual(expect.arrayContaining(['overflow-x-auto', 'snap-x', 'snap-proximity']));
        // The chevron is the scroller's sibling: a mask on the scroller would erase a child.
        expect(scroller.nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
    });

    // A flex or grid item cannot shrink below its content unless its minimum width is 0 (or it is itself the scroller).
    // A wrapper without `min-w-0` between the parent row and the scroller let the whole chip strip widen the page: at
    // 320 px the search Sheet's applied-filter row scrolled the PAGE sideways (search.spec.ts, "at six ingredients on a
    // phone"). jsdom computes no layout, so this pins the class on every box in that chain; Playwright proves the page.
    it('lets every box from the row down to its scroller shrink, so the chips never widen the page', () => {
        const { container } = render(
            <ChipRow mode="input" label="Applied filters" overflow="scroll">
                <Chip kind="input" label="Vegan" removeLabel="Remove Vegan" onRemove={vi.fn()} />
            </ChipRow>,
        );

        const scroller = screen
            .getByRole('group', { name: 'Applied filters' })
            .closest('[class*="overflow-x-auto"]') as HTMLElement;
        const chain: HTMLElement[] = [];

        for (let box = scroller.parentElement; box !== null && box !== container; box = box.parentElement) {
            chain.push(box);
        }

        expect(chain.length).toBeGreaterThan(0);
        expect(chain.filter((box) => !tokensOf(box).includes('min-w-0'))).toEqual([]);
    });

    it('draws the same scroller around a choice row that scrolls', () => {
        render(
            <ChipRow
                mode="choice"
                label="Cuisine"
                overflow="scroll"
                value="thai"
                onChange={vi.fn()}
                options={[
                    { value: 'thai', label: 'Thai' },
                    { value: 'greek', label: 'Greek' },
                ]}
            />,
        );

        const group = screen.getByRole('radiogroup', { name: 'Cuisine' });

        expect(tokensOf(group)).toEqual(expect.arrayContaining(['flex-nowrap', 'pe-4']));
        const scroller = group.closest('[class*="snap-proximity"]');

        expect(scroller).not.toBeNull();
        expect(scroller).not.toBe(group);
    });

    it('wraps to further lines when its overflow is wrap', () => {
        render(
            <ChipRow mode="filter" label="Diet" overflow="wrap">
                <Chip kind="filter" label="Vegan" selected={false} onPress={vi.fn()} />
            </ChipRow>,
        );

        expect(tokensOf(screen.getByRole('group', { name: 'Diet' }))).toContain('flex-wrap');
        expect(tokensOf(screen.getByRole('group', { name: 'Diet' }))).not.toContain('overflow-x-auto');
        // A wrapping row is never a scroller: it has no chevron and nothing to scroll.
        expect(screen.getByRole('group', { name: 'Diet' }).closest('[class*="overflow-x-auto"]')).toBeNull();
    });
});

describe('chip row geometry — the scroller room follows the chip overlay', () => {
    // The overlay reaches 8 px past a 32 px pill (`chipClass`), and a row that scrolls sideways clips vertically too, so the
    // line must keep 8 px above and below it on a coarse pointer — and the wrapper must cancel exactly that, or the layout
    // moves. Two numbers, one fact: they are derived from each other here so one cannot change without the other.
    it('keeps 8 px of room above and below a scrolling line, and cancels exactly that in the wrapper', () => {
        const overlay = /pointer-coarse:before:-inset-y-(\d+(?:\.\d+)?)/u.exec(chipClass(false))?.[1];

        expect(overlay).toBe('2');
        expect(chipRowClass('scroll').split(/\s+/u)).toContain(`pointer-coarse:py-${overlay ?? ''}`);
        expect(SCROLL_BOX_CLASS.split(/\s+/u)).toContain(`pointer-coarse:-my-${overlay ?? ''}`);
    });
});

/** A chip's own glyph (the filter check, the input remove) is part of its label, so it is in `rem` like the label. */
describe('Chip (web) glyph follows its label', () => {
    it('draws the selected filter check and the input remove in rem, 1 rem at 1x', () => {
        const filter = render(<Chip kind="filter" label="Vegan" selected onPress={vi.fn()} />);

        expect(filter.container.querySelector<SVGElement>('svg.lucide')?.style.width).toBe('1rem');
        cleanup();

        const input = render(<Chip kind="input" label="Vegan" removeLabel="Remove Vegan" onRemove={vi.fn()} />);

        expect(input.container.querySelector<SVGElement>('svg.lucide')?.style.width).toBe('1rem');
    });

    it('draws the ChipRow choice check in rem too', () => {
        const { container } = render(<Choice initial="easy" />);

        expect(container.querySelector<SVGElement>('svg.lucide')?.style.width).toBe('1rem');
    });
});
