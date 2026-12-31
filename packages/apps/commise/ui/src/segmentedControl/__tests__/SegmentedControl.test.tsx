import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { surfaceToneClass } from '../../surfaceTone/surfaceToneClass.js';
import { SegmentedControl } from '../SegmentedControl.js';

/**
 * SegmentedControl (web) — spec §1.11: a `pearl` track, the selected segment `paper` with `shadow-sm` and an `ink` 600
 * label, the others `inkMuted`; 44 px tall; every segment the same width (`room`). A route is a `nav` of links, a view a
 * Radix `RadioGroup`.
 */

afterEach(cleanup);

const tokensOf = (element: Element): readonly string[] => element.className.split(/\s+/u);

const PLACES = [
    { id: 'mine', label: 'My recipes', href: '/en-US/recipes' },
    { id: 'collections', label: 'Collections', href: '/en-US/recipes/collections' },
] as const;

describe('SegmentedControl (web) — route', () => {
    it('is a nav of links named by its label, the current one aria-current="page"', () => {
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={vi.fn()} />);

        const nav = screen.getByRole('navigation', { name: 'Recipes' });
        const mine = within(nav).getByRole('link', { name: 'My recipes' });

        expect(mine.getAttribute('aria-current')).toBe('page');
        expect(mine.getAttribute('href')).toBe('/en-US/recipes');
        expect(within(nav).getByRole('link', { name: 'Collections' }).hasAttribute('aria-current')).toBe(false);
    });

    it('hands a plain click to onSelect and cancels the link’s own navigation', () => {
        const onSelect = vi.fn();
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={onSelect} />);

        const clicked = fireEvent.click(screen.getByRole('link', { name: 'Collections' }));

        expect(onSelect).toHaveBeenCalledWith('collections');
        expect(clicked).toBe(false);
    });

    it('leaves a modified click (a new tab) to the browser', () => {
        const onSelect = vi.fn();
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={onSelect} />);

        const clicked = fireEvent.click(screen.getByRole('link', { name: 'Collections' }), { metaKey: true });

        expect(onSelect).not.toHaveBeenCalled();
        expect(clicked).toBe(true);
    });

    it('draws a segment with no href as a button that still says it is current', async () => {
        const user = userEvent.setup();
        const onSelect = vi.fn();
        render(
            <SegmentedControl
                form="route"
                label="Recipes"
                segments={[
                    { id: 'mine', label: 'My recipes' },
                    { id: 'collections', label: 'Collections' },
                ]}
                current="mine"
                onSelect={onSelect}
            />,
        );

        expect(screen.getByRole('button', { name: 'My recipes' }).getAttribute('aria-current')).toBe('page');

        await user.click(screen.getByRole('button', { name: 'Collections' }));

        expect(onSelect).toHaveBeenCalledWith('collections');
    });

    it('paints the current segment paper with a shadow and an ink 600 label, the rest inkMuted, on a pearl track', () => {
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={vi.fn()} />);

        expect(tokensOf(screen.getByRole('link', { name: 'My recipes' }))).toEqual(
            expect.arrayContaining(['bg-paper', 'shadow-sm', 'text-ink', 'font-semibold']),
        );
        expect(tokensOf(screen.getByRole('link', { name: 'Collections' }))).toEqual(
            expect.arrayContaining(['text-ink-muted', 'hover:text-ink']),
        );
        expect(tokensOf(screen.getByRole('link', { name: 'Collections' }))).not.toContain('bg-paper');
        expect(tokensOf(screen.getByRole('navigation', { name: 'Recipes' }).firstElementChild as Element)).toEqual(
            expect.arrayContaining([...surfaceToneClass('muted').split(' '), 'min-h-11', 'rounded-full']),
        );
    });

    it('gives every segment the same share of the track, and the focusRing', () => {
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={vi.fn()} />);

        for (const name of ['My recipes', 'Collections']) {
            expect(tokensOf(screen.getByRole('link', { name }))).toEqual(
                expect.arrayContaining(['flex-1', 'basis-0', 'focus-visible:ring-(--cm-ring,var(--color-focus-ring))']),
            );
        }
    });
});

const VIEWS = [
    { id: 'list', label: 'List view', icon: 'menu' },
    { id: 'grid', label: 'Grid view', icon: 'house' },
] as const;

function ViewSwitch() {
    const [value, setValue] = useState('list');

    return <SegmentedControl form="view" label="Layout" segments={VIEWS} value={value} onChange={setValue} />;
}

describe('SegmentedControl (web) — view', () => {
    it('is a radio group named by its label, the value checked', () => {
        render(<ViewSwitch />);

        const group = screen.getByRole('radiogroup', { name: 'Layout' });

        expect(within(group).getByRole('radio', { name: 'List view' }).getAttribute('aria-checked')).toBe('true');
        expect(within(group).getByRole('radio', { name: 'Grid view' }).getAttribute('aria-checked')).toBe('false');
    });

    it('switches on click and with the arrow keys', async () => {
        const user = userEvent.setup();
        render(<ViewSwitch />);

        await user.click(screen.getByRole('radio', { name: 'Grid view' }));
        expect(screen.getByRole('radio', { name: 'Grid view' }).getAttribute('aria-checked')).toBe('true');

        await user.keyboard('{ArrowLeft>}');
        await waitFor(() =>
            expect(screen.getByRole('radio', { name: 'List view' }).getAttribute('aria-checked')).toBe('true'),
        );
        await user.keyboard('{/ArrowLeft}');
    });

    it('draws a segment’s glyph before its label', () => {
        render(<ViewSwitch />);

        expect(screen.getByRole('radio', { name: 'List view' }).querySelector('svg.lucide-menu')).not.toBeNull();
    });

    // Parity item 11 (`componentFixes` §8): steel is an accent, not a fill, so the selected segment stays paper on the
    // surfaceMuted track (about 1.18:1, which fails SC 1.4.11) and gains a 1 px lineControl edge (3.09:1 light, 3.93:1
    // dark). Every OTHER segment carries a transparent 1 px edge, so selecting one moves nothing. Mutation lens: drop the
    // edge on either form, or leave the others borderless, and a row fails.
    it.each([
        [
            'route',
            () =>
                render(
                    <SegmentedControl
                        form="route"
                        label="Recipes"
                        segments={PLACES}
                        current="mine"
                        onSelect={vi.fn()}
                    />,
                ),
            'link',
        ],
        ['view', () => render(<ViewSwitch />), 'radio'],
    ] as const)(
        '%s: the current segment keeps paper and gains a lineControl edge; the others hold a transparent one',
        (_form, draw, role) => {
            draw();
            const all = screen.getAllByRole(role);
            const current = tokensOf(all[0] as HTMLElement);
            const others = all.slice(1).map((segment) => tokensOf(segment));

            expect(current).toEqual(expect.arrayContaining(['bg-paper', 'shadow-sm', 'border', 'border-line-control']));
            expect(current).not.toContain('border-transparent');

            for (const tokens of others) {
                expect(tokens).toEqual(expect.arrayContaining(['border', 'border-transparent']));
                expect(tokens).not.toContain('border-line-control');
            }
        },
    );

    it('paints the checked segment as the current one', () => {
        render(<ViewSwitch />);

        expect(tokensOf(screen.getByRole('radio', { name: 'List view' }))).toEqual(
            expect.arrayContaining(['bg-paper', 'shadow-sm', 'text-ink']),
        );
        expect(tokensOf(screen.getByRole('radio', { name: 'Grid view' }))).toContain('text-ink-muted');
    });

    // Slice 4 (`buildSpec.md` §4.3, the library's list/grid switch): icon-only segments keep their names.
    it('hides the labels of an icon-only switch from sight, never from the accessible name', () => {
        render(
            <SegmentedControl
                form="view"
                label="View"
                labelVisibility="hidden"
                value="list"
                onChange={() => undefined}
                segments={[
                    { id: 'list', label: 'List view', icon: 'list' },
                    { id: 'grid', label: 'Grid view', icon: 'layoutGrid' },
                ]}
            />,
        );
        const list = screen.getByRole('radio', { name: 'List view' });

        expect(list.querySelector('svg')).not.toBeNull();
        expect(screen.getByText('List view').className).toContain('sr-only');
    });

    /**
     * F5 and the collection-detail finding (`evaluateFinal.md`): an icon-only switch spanned the whole row (1,120 px for
     * two glyphs at 1440) and squeezed the Sort button beside it to three lines. It takes its content's width; only a
     * labelled switch shares the row.
     */
    it('sizes an icon-only switch to its glyphs, never to the whole row', () => {
        render(
            <SegmentedControl
                form="view"
                label="View"
                labelVisibility="hidden"
                value="list"
                onChange={() => undefined}
                segments={[
                    { id: 'list', label: 'List view', icon: 'list' },
                    { id: 'grid', label: 'Grid view', icon: 'layoutGrid' },
                ]}
            />,
        );

        const group = screen.getByRole('radiogroup', { name: 'View' });

        expect(tokensOf(group)).not.toContain('w-full');
        expect(tokensOf(group)).toContain('shrink-0');
        expect(tokensOf(screen.getByRole('radio', { name: 'List view' }))).not.toContain('flex-1');
        expect(tokensOf(screen.getByRole('radio', { name: 'List view' }))).toContain('min-w-11');
    });
});

describe('SegmentedControl (web) — route width (W-25)', () => {
    const PLACES = [
        { id: 'mine', label: 'My recipes', href: '/en-US/recipes' },
        { id: 'collections', label: 'Collections', href: '/en-US/collections' },
    ];
    const tokens = (element: Element): readonly string[] => element.className.split(/\s+/u);

    it('fills the row by default, as before', () => {
        render(<SegmentedControl form="route" label="Recipes" segments={PLACES} current="mine" onSelect={vi.fn()} />);
        const track = screen.getByRole('link', { name: 'My recipes' }).parentElement as HTMLElement;

        expect(tokens(track)).toContain('w-full');
        expect(tokens(track)).not.toContain('inline-flex');
    });

    it('takes its content’s width with width="content", each segment at least 136 px', () => {
        render(
            <SegmentedControl
                form="route"
                label="Recipes"
                width="content"
                segments={PLACES}
                current="mine"
                onSelect={vi.fn()}
            />,
        );
        const track = screen.getByRole('link', { name: 'My recipes' }).parentElement as HTMLElement;

        expect(tokens(track)).toContain('inline-flex');
        expect(tokens(track)).not.toContain('w-full');
        expect(tokens(screen.getByRole('link', { name: 'My recipes' }))).toContain('min-w-[8.5rem]');
    });

    it('fills the row in a narrow container and takes its content’s width from 600, with width="adaptive"', () => {
        render(
            <SegmentedControl
                form="route"
                label="Recipes"
                width="adaptive"
                segments={PLACES}
                current="mine"
                onSelect={vi.fn()}
            />,
        );
        const track = screen.getByRole('link', { name: 'My recipes' }).parentElement as HTMLElement;
        const segment = screen.getByRole('link', { name: 'My recipes' });

        expect(tokens(track)).toEqual(
            expect.arrayContaining(['w-full', '@regular/main:inline-flex', '@regular/main:w-auto']),
        );
        expect(tokens(segment)).toEqual(
            expect.arrayContaining(['flex-1', '@regular/main:flex-none', '@regular/main:min-w-[8.5rem]']),
        );
    });
});

/**
 * #588 (R3): a wrapped or stacked label is never cut to fit. No segment of any form carries `truncate`, `line-clamp` or
 * `nowrap`, the route stays a `nav` of links (no tablist), and every segment keeps its name and its state. Mutation
 * lens: add `truncate` to the segment base, or render the route as a tablist, and a row fails.
 */
describe('SegmentedControl (web) — nothing is cut or re-roled at large text (#588)', () => {
    const CUT = /^(?:truncate|line-clamp-.+|whitespace-nowrap|text-nowrap|text-ellipsis)$/u;
    /** An SVG glyph has no string `className`, so read the attribute. */
    const classesOf = (element: Element): string[] => (element.getAttribute('class') ?? '').split(/\s+/u);
    /** Every element in the subtree, the root included. */
    const insideOf = (root: Element): Element[] => [root, ...root.querySelectorAll('*')];
    const VIEWS = [
        { id: 'list', label: 'List view', icon: 'list' },
        { id: 'grid', label: 'Grid view', icon: 'layoutGrid' },
    ] as const;

    it.each(['share', 'adaptive', 'content'] as const)(
        'the %s route segments carry no cutting class and no tablist',
        (width) => {
            render(
                <SegmentedControl
                    form="route"
                    label="Recipes"
                    segments={PLACES}
                    current="mine"
                    onSelect={vi.fn()}
                    width={width}
                />,
            );

            for (const link of screen.getAllByRole('link')) {
                for (const element of [link.parentElement ?? link, ...insideOf(link)]) {
                    expect(classesOf(element).filter((token) => CUT.test(token))).toEqual([]);
                }
            }

            expect(screen.queryByRole('tablist')).toBeNull();
            expect(screen.queryByRole('tab')).toBeNull();
        },
    );

    it('the icon view segments carry no cutting class and keep their names and checked state', () => {
        render(
            <SegmentedControl
                form="view"
                label="View"
                labelVisibility="hidden"
                value="list"
                onChange={vi.fn()}
                segments={VIEWS}
            />,
        );

        const list = screen.getByRole('radio', { name: 'List view' });

        expect(list.getAttribute('aria-checked')).toBe('true');
        expect(screen.getByRole('radio', { name: 'Grid view' }).getAttribute('aria-checked')).toBe('false');

        for (const radio of screen.getAllByRole('radio')) {
            for (const element of insideOf(radio)) {
                expect(classesOf(element).filter((token) => CUT.test(token))).toEqual([]);
            }
        }
    });
});
