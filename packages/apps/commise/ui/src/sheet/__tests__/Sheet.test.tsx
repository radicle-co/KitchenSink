/**
 * Sheet (web) — the design-system sheet over `@radix-ui/react-dialog` (`docs/design/ingredientSpecialization.md`
 * §S8.1).
 *
 * Covers every state the spec names: closed; open and named (title plus `labelledBy`, `describedBy`, modal); every
 * close route; focus on open (the title, unless content took focus itself) and back to a sibling opener on close;
 * the two sizes; and the collapse, which needs an on-screen keyboard AND focus in the toolbar's controls, hides the
 * footer, moves the heading into the title row, and never remounts the focused input.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type JSX, type ReactNode } from 'react';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { ICON_BUTTON_CLASS, ICON_BUTTON_TONE_CLASS } from '../../iconButton/IconButton.js';
import type { SheetProps } from '../props.js';
import { Sheet } from '../Sheet.js';

afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, 'visualViewport');
});

/** Stand in for a mobile browser's visual viewport; `height` below `innerHeight` by 150+ reads as a keyboard. */
function stubViewport(
    height: number,
    scale = 1,
    offsetTop = 0,
): EventTarget & { height: number; scale: number; offsetTop: number } {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });

    const viewport = Object.assign(new EventTarget(), { height, scale, offsetTop });

    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });

    return viewport;
}

const TOOLBAR = { heading: <span>Search 40 options</span>, controls: <input aria-label="Search" /> };

/** Content that takes focus itself once it is on screen, as the row editor's Needs review notice does. */
function Focuser(): JSX.Element {
    return <div ref={(node) => node?.focus()} role="group" aria-label="Notice" tabIndex={-1} />;
}

/** A sheet opened by a SIBLING control, the only way the design system's callers open one. */
function Host(props: {
    readonly overrides?: Partial<SheetProps>;
    readonly onOpenChange?: (open: boolean) => void;
    readonly children?: ReactNode;
}): JSX.Element {
    const [open, setOpen] = useState(false);

    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                Open
            </button>
            <Sheet
                open={open}
                onOpenChange={(next) => {
                    props.onOpenChange?.(next);
                    setOpen(next);
                }}
                title="Add details"
                closeLabel="Close details"
                size="content"
                footer={<button type="button">Remove details</button>}
                {...props.overrides}
            >
                {props.children ?? <p>Flat half</p>}
            </Sheet>
        </>
    );
}

async function openHost(element: JSX.Element): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup();

    render(element);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    return user;
}

describe('Sheet (web)', () => {
    it('renders nothing while closed', () => {
        render(<Host />);

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is a modal dialog named by its title then labelledBy, and described by describedBy', async () => {
        await openHost(
            <Host overrides={{ labelledBy: ['food'], describedBy: ['intro'] }}>
                <p id="food">Beef brisket</p>
                <p id="intro">Nutrition uses the one you pick.</p>
            </Host>,
        );

        const dialog = screen.getByRole('dialog', { name: 'Add details Beef brisket' });

        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(dialog.getAttribute('aria-describedby')).toBe('intro');
    });

    it('leaves aria-describedby unset with no describedBy', async () => {
        await openHost(<Host />);

        expect(screen.getByRole('dialog').hasAttribute('aria-describedby')).toBe(false);
    });

    // Close is the shared icon button, so its target is the icon button's 44 px square (every token of
    // `ICON_BUTTON_CLASS`), not a 48 px one.
    it('closes through Close, named by closeLabel and the icon button target (44 px square)', async () => {
        const onOpenChange = vi.fn();
        const user = await openHost(<Host onOpenChange={onOpenChange} />);
        const close = screen.getByRole('button', { name: 'Close details' });

        expect(close.className.split(/\s+/u)).toEqual(expect.arrayContaining(ICON_BUTTON_CLASS.split(' ')));
        expect(close.className).not.toContain('h-12');
        // The muted tone, and not the ink one.
        expect(close.className.split(/\s+/u)).toContain(ICON_BUTTON_TONE_CLASS.inkMuted);
        expect(close.className.split(/\s+/u)).not.toContain(ICON_BUTTON_TONE_CLASS.ink);
        // The house focus ring (`Wizard.tsx`): the browser's outline is replaced, never removed without one.
        expect(close.className).toContain('focus-visible:ring-2');
        expect(close.className).toContain('focus-visible:ring-(--cm-ring,var(--color-focus-ring))');

        await user.click(close);

        expect(onOpenChange).toHaveBeenLastCalledWith(false);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('closes through Escape', async () => {
        const onOpenChange = vi.fn();
        const user = await openHost(<Host onOpenChange={onOpenChange} />);

        await user.keyboard('{Escape}');

        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });

    it('closes through a press on the overlay', async () => {
        const onOpenChange = vi.fn();

        await openHost(<Host onOpenChange={onOpenChange} />);
        act(() => {
            fireEvent.pointerDown(document.body);
            fireEvent.pointerUp(document.body);
            fireEvent.click(document.body);
        });

        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });

    describe('onShown', () => {
        it('is called once when the sheet opens, so a host can move focus into it', async () => {
            const onShown = vi.fn();

            await openHost(<Host overrides={{ onShown }} />);

            expect(onShown).toHaveBeenCalledTimes(1);
        });
    });

    describe('onDismissed', () => {
        it('is called once after each close, by any route, off screen and with focus back on the opener', async () => {
            const dialogsSeen: (HTMLElement | null)[] = [];
            const focusSeen: (Element | null)[] = [];
            const onDismissed = vi.fn(() => {
                dialogsSeen.push(screen.queryByRole('dialog'));
                focusSeen.push(document.activeElement);
            });
            const user = await openHost(<Host overrides={{ onDismissed }} />);

            expect(onDismissed).not.toHaveBeenCalled();

            await user.click(screen.getByRole('button', { name: 'Close details' }));
            expect(onDismissed).toHaveBeenCalledTimes(1);

            await user.click(screen.getByRole('button', { name: 'Open' }));
            expect(onDismissed).toHaveBeenCalledTimes(1);

            await user.keyboard('{Escape}');
            expect(onDismissed).toHaveBeenCalledTimes(2);
            expect(dialogsSeen).toStrictEqual([null, null]);
            expect(focusSeen).toStrictEqual([
                screen.getByRole('button', { name: 'Open' }),
                screen.getByRole('button', { name: 'Open' }),
            ]);
        });

        it('is not called for a sheet that mounts closed, or on a re-render while open', async () => {
            const onDismissed = vi.fn();
            const { rerender } = render(
                <Sheet open={false} onOpenChange={vi.fn()} title="Add details" closeLabel="Close" size="content">
                    <p>Flat half</p>
                </Sheet>,
            );

            rerender(
                <Sheet
                    open
                    onOpenChange={vi.fn()}
                    onDismissed={onDismissed}
                    title="Add details"
                    closeLabel="Close"
                    size="content"
                >
                    <p>Flat half</p>
                </Sheet>,
            );
            rerender(
                <Sheet
                    open
                    onOpenChange={vi.fn()}
                    onDismissed={onDismissed}
                    title="Edit details"
                    closeLabel="Close"
                    size="content"
                >
                    <p>Point half</p>
                </Sheet>,
            );

            expect(onDismissed).not.toHaveBeenCalled();
        });
    });

    it('moves focus to the title on open', async () => {
        await openHost(<Host />);

        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Add details' }));
    });

    it('screenReaderLanding="content" does not move focus to the title', async () => {
        await openHost(<Host overrides={{ screenReaderLanding: 'content' }} />);

        expect(document.activeElement).not.toBe(screen.getByRole('heading', { name: 'Add details' }));
    });

    it('screenReaderLanding="content" leaves focus on content that focuses itself after the open', async () => {
        await openHost(
            <Host overrides={{ screenReaderLanding: 'content' }}>
                <Focuser />
            </Host>,
        );

        expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Notice' }));
    });

    it('screenReaderLanding="title" is the default and moves focus to the title', async () => {
        await openHost(<Host overrides={{ screenReaderLanding: 'title' }} />);

        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Add details' }));
    });

    it('leaves focus on content that focused itself on mount', async () => {
        await openHost(
            <Host>
                <input aria-label="Search" autoFocus />
            </Host>,
        );

        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Search' }));
    });

    it('returns focus to the sibling that opened it, from Close and from Escape', async () => {
        const user = await openHost(<Host />);

        await user.click(screen.getByRole('button', { name: 'Close details' }));
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));

        await user.click(screen.getByRole('button', { name: 'Open' }));
        await user.keyboard('{Escape}');
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
    });

    it('holds 85% of the visible height from sm at size full, and grows with content at size content', async () => {
        // ⛔ EXACTLY ONE `sm:h-` utility per size. Two height utilities for one variant are decided by the order
        // Tailwind emits them, not the order they appear in the class string, so a shared `sm:h-auto` would win over
        // the `full` height and make `full` a content-height sheet with every class-text check still green.
        // CL-394: the 85% is of the VISIBLE height (a keyboard shrinks it), no longer `85vh`.
        const heights = (): readonly string[] =>
            screen
                .getByRole('dialog')
                .className.split(/\s+/u)
                .filter((utility) => utility.startsWith('sm:h-'));
        const user = await openHost(<Host overrides={{ size: 'full' }} />);

        expect(heights()).toStrictEqual(['sm:h-[calc(var(--sheet-visible-height,100dvh)*0.85)]']);

        await user.keyboard('{Escape}');
        cleanup();
        await openHost(<Host />);

        expect(heights()).toStrictEqual(['sm:h-auto']);
    });

    /**
     * E24 (`page`): the preview of a recipe is a PAGE, not a dialog, from `sm`: the whole visible height, and up to the
     * detail column (`content-detail`, 72 rem = `max-w-6xl`). `full` is the picker's 85% dialog and must not move.
     * Every sm geometry utility is asserted as ONE per size (Tailwind decides between two of one variant by emit
     * order, so a leftover shared `sm:max-h-` / `sm:max-w-` would silently beat the page's).
     */
    describe('size page', () => {
        const smUtilities = (prefix: string): readonly string[] =>
            screen
                .getByRole('dialog')
                .className.split(/\s+/u)
                .filter((utility) => utility.startsWith(prefix));

        // CL-394 (designer spec section 2): from `sm` a page sheet leaves a 2 rem strip of the page behind, so it reads
        // as a sheet and not a new page. It was the whole visible height, with a matching `max-h-`.
        it('takes the visible height less 2 rem from sm, and widens to the detail column', async () => {
            await openHost(<Host overrides={{ size: 'page' }} />);

            expect(smUtilities('sm:h-')).toStrictEqual(['sm:h-[calc(var(--sheet-visible-height,100dvh)-2rem)]']);
            expect(smUtilities('sm:max-h-')).toStrictEqual([]);
            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-6xl']);
        });

        it('fills the visible box below sm, as full does', async () => {
            await openHost(<Host overrides={{ size: 'page' }} />);

            const classes = screen.getByRole('dialog').className.split(/\s+/u);

            expect(classes).toContain('top-[var(--sheet-visible-top,0px)]');
            expect(classes).toContain('h-[var(--sheet-visible-height,100dvh)]');
            expect(classes.some((utility) => utility.startsWith('bottom-'))).toBe(false);
        });

        // CL-394 (designer spec section 2): `content` and `full` share one 560 px (35 rem) cap, and `content` is
        // capped at 85% of the visible height, where `full` IS 85% (a fixed height). They were the house dialog,
        // `max-w-lg`.
        it('gives full and content one 35 rem cap, and caps only content at 85% of the visible height', async () => {
            const user = await openHost(<Host overrides={{ size: 'full' }} />);

            expect(smUtilities('sm:max-h-')).toStrictEqual([]);
            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-[35rem]']);

            await user.keyboard('{Escape}');
            cleanup();
            await openHost(<Host />);

            expect(smUtilities('sm:max-h-')).toStrictEqual([
                'sm:max-h-[calc(var(--sheet-visible-height,100dvh)*0.85)]',
            ]);
            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-[35rem]']);
        });
    });

    /**
     * CL-394 (designer spec sections 1 and 2, P61, owner ruling 2026-11-17): a sheet is a bottom sheet at EVERY width,
     * anchored to the foot of the visible box and centred horizontally by `mx-auto`; only a dialog is centred in it.
     * Every geometry property is ONE utility per cell (emission order, not class order, decides two of one variant).
     */
    describe('from sm (CL-394)', () => {
        const FOOT = 'bottom-[calc(100%-var(--sheet-visible-top,0px)-var(--sheet-visible-height,100%))]';
        const classesOf = (): readonly string[] => screen.getByRole('dialog').className.split(/\s+/u);
        const smUtilities = (prefix: string): readonly string[] =>
            classesOf().filter((utility) => utility.startsWith(prefix));

        it.each(['content', 'full', 'page'] as const)(
            'draws a %s sheet as a bottom sheet, never centred in the window',
            async (size) => {
                await openHost(<Host overrides={{ size }} />);

                const classes = classesOf();

                expect(classes).not.toContain('sm:left-1/2');
                expect(classes.filter((utility) => /^sm:-?translate-/u.test(utility))).toStrictEqual([]);
                expect(classes.filter((utility) => /^sm:top-\[calc\(.*\/2\)\]$/u.test(utility))).toStrictEqual([]);
                expect(classes).not.toContain('sm:bottom-auto');
                expect(classes).toEqual(expect.arrayContaining(['sm:mx-auto', 'sm:rounded-t-xl', 'sm:shadow-lg']));
                expect(classes).not.toContain('sm:rounded-xl');
            },
        );

        it('anchors a content sheet to the foot of the visible box with the one phone utility', async () => {
            await openHost(<Host />);

            expect(classesOf()).toContain(FOOT);
            expect(smUtilities('sm:bottom-')).toStrictEqual([]);
            expect(smUtilities('sm:h-')).toStrictEqual(['sm:h-auto']);
            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-[35rem]']);
        });

        it.each(['full', 'page'] as const)(
            'takes a %s sheet off the top and anchors it to the same foot, so the keyboard lifts it',
            async (size) => {
                await openHost(<Host overrides={{ size }} />);

                expect(classesOf()).toContain('sm:top-auto');
                expect(smUtilities('sm:bottom-')).toStrictEqual([`sm:${FOOT}`]);
            },
        );

        it('keeps a dialog centred in the visible box, 448 px wide, as tall as its content', async () => {
            await openHost(<Host overrides={{ presentation: 'dialog' }} />);

            const classes = classesOf();

            expect(classes).toEqual(
                expect.arrayContaining([
                    'sm:inset-x-auto',
                    'sm:left-1/2',
                    'sm:-translate-x-1/2',
                    'sm:-translate-y-1/2',
                    'sm:bottom-auto',
                    'sm:rounded-xl',
                    'sm:shadow-lg',
                ]),
            );
            expect(smUtilities('sm:h-')).toStrictEqual(['sm:h-auto']);
            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-md']);
            expect(smUtilities('sm:max-h-')).toStrictEqual(['sm:max-h-[min(85vh,var(--sheet-visible-height,85vh))]']);
        });

        // The union makes the one illegal combination unrepresentable: a dialog is only ever `content`.
        it('types a dialog as size content only', () => {
            type Dialog = Extract<SheetProps, { readonly presentation: 'dialog' }>;

            expectTypeOf<Dialog['size']>().toEqualTypeOf<'content'>();
            expectTypeOf<SheetProps['size']>().toEqualTypeOf<'content' | 'full' | 'page'>();
        });
    });

    // The designer's approval fixes: a host with a change in flight says so on the sheet itself, not only on its confirm.
    describe('busy', () => {
        it('marks the dialog aria-busy while the host says it is busy, and not otherwise', async () => {
            await openHost(<Host overrides={{ busy: true }} />);
            expect(screen.getByRole('dialog').getAttribute('aria-busy')).toBe('true');

            cleanup();
            await openHost(<Host />);
            expect(screen.getByRole('dialog').getAttribute('aria-busy')).toBeNull();
        });
    });

    /**
     * Owner ruling 2026-10-26 (platform guidelines): a `dialog` presentation is a bottom sheet below `sm`, as `content`, and
     * from `sm` a CENTRED DIALOG at most 448 px wide (`max-w-md`) - one `sm:max-w-` utility, not two.
     */
    describe('presentation dialog', () => {
        const smUtilities = (prefix: string): readonly string[] =>
            screen
                .getByRole('dialog')
                .className.split(/\s+/u)
                .filter((utility) => utility.startsWith(prefix));

        it('is at most 448 px wide from sm, and still a bottom sheet below it', async () => {
            await openHost(<Host overrides={{ presentation: 'dialog' }} />);

            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-md']);
            expect(smUtilities('bottom-')).toHaveLength(1);
        });

        // CL-394: the default presentation is a bottom sheet at 35 rem, no longer the house dialog width.
        it('leaves the default presentation a bottom sheet at 35 rem', async () => {
            await openHost(<Host />);

            expect(smUtilities('sm:max-w-')).toStrictEqual(['sm:max-w-[35rem]']);
        });
    });

    /**
     * F11 (`evaluateFinal.md`): every web sheet filled a phone, short tasks included. Native was right. A `content` sheet
     * below sm is a bottom sheet: anchored to the foot of the VISIBLE box (so a keyboard lifts it), as tall as its
     * content up to the visible height less a gap, with rounded top corners. `full` keeps the whole visible box.
     */
    it('draws a content sheet below sm as a bottom sheet, as tall as its content', async () => {
        await openHost(<Host />);

        const classes = screen.getByRole('dialog').className.split(/\s+/u);

        expect(classes).toContain('bottom-[calc(100%-var(--sheet-visible-top,0px)-var(--sheet-visible-height,100%))]');
        expect(classes).toContain('max-h-[calc(var(--sheet-visible-height,100dvh)-2rem)]');
        expect(classes).toContain('rounded-t-xl');
        expect(classes).not.toContain('sm:bottom-auto');
        expect(classes.filter((utility) => /^(?:h|top)-/u.test(utility))).toStrictEqual([]);
    });

    it('keeps a full sheet below sm on the whole visible box', async () => {
        await openHost(<Host overrides={{ size: 'full' }} />);

        const classes = screen.getByRole('dialog').className.split(/\s+/u);

        expect(classes).toContain('h-[var(--sheet-visible-height,100dvh)]');
        expect(classes.some((utility) => utility.startsWith('bottom-'))).toBe(false);
    });

    // F8: a sheet title is `barTitle`, Inter 17/600 (`buildSpec.md` §1.5). Manrope sets names only.
    it('sets the title in the barTitle role, never the display face', async () => {
        await openHost(<Host />);

        const title = screen.getByRole('heading', { name: 'Add details' });

        expect(title.className).toContain('text-bar-title');
        expect(title.className).not.toContain('font-display');
    });

    // REWRITTEN from W-23 ("sheet header truncate:1"): the designer ruled that a sheet title wraps and is never clipped, so
    // a cook at a large text size reads all of it. The full string is the heading's text and the dialog's accessible name.
    it('wraps a long title in full instead of clipping it, with the full text still its name', async () => {
        const long = 'Add to Weeknight dinners for the whole family and any guests who drop by';

        await openHost(<Host overrides={{ title: long }} />);

        const title = screen.getByRole('heading', { name: long });

        expect(title.className.split(/\s+/u)).not.toContain('truncate');
        expect(title.className.split(/\s+/u)).toContain('break-words');
        expect(screen.getByRole('dialog', { name: long })).toBeTruthy();
    });

    it('draws a hairline above the footer', async () => {
        await openHost(<Host />);

        expect(screen.getByRole('button', { name: 'Remove details' }).parentElement?.className).toContain('border-t');
    });

    // KTD8 (designer D11): the scroll region reserves its scrollbar gutter when it holds a DialogActions row, so an
    // overflow that starts or ends never changes the row's width. The condition is the CSS `:has()` on the wrapper's
    // marker, which jsdom does not evaluate; the built-CSS behaviour is proved by the Playwright describe.
    it('reserves the scrollbar gutter only through a :has() on the DialogActions marker', async () => {
        await openHost(<Host />);

        const region = screen.getByRole('button', { name: 'Remove details' }).parentElement
            ?.parentElement as HTMLElement;

        expect(region.className.split(/\s+/u)).toContain('has-[[data-dialog-actions]]:[scrollbar-gutter:stable]');
        expect(region.className).not.toMatch(/(^|\s)\[scrollbar-gutter:stable\]/u);
    });

    describe('the collapse', () => {
        it('shows the heading under the title, and the footer, while nothing is collapsed', async () => {
            stubViewport(800);
            await openHost(<Host overrides={{ toolbar: TOOLBAR }} />);

            expect(screen.getByText('Search 40 options')).toBeDefined();
            expect(screen.getByRole('button', { name: 'Remove details' })).toBeDefined();
            expect(screen.getByRole('heading', { name: 'Add details' }).className).not.toContain('sr-only');
        });

        it('collapses with a keyboard open and focus in the controls, keeping the same input focused', async () => {
            stubViewport(400);
            const user = await openHost(<Host overrides={{ toolbar: TOOLBAR }} />);
            const input = screen.getByRole('textbox', { name: 'Search' });

            const close = screen.getByRole('button', { name: 'Close details' });

            await user.click(input);

            expect(screen.getByRole('heading', { name: 'Add details' }).className).toContain('sr-only');
            expect(screen.getByRole('button', { name: 'Close details' })).toBe(close);
            expect(screen.getByRole('dialog', { name: 'Add details' })).toBeDefined();
            expect(screen.getByText('Search 40 options')).toBeDefined();
            expect(screen.queryByRole('button', { name: 'Remove details' })).toBeNull();
            expect(screen.getByRole('button', { name: 'Close details' })).toBeDefined();
            expect(document.activeElement).toBe(input);
        });

        it('expands when the keyboard closes, and the same input still has focus', async () => {
            const viewport = stubViewport(400);
            const user = await openHost(<Host overrides={{ toolbar: TOOLBAR }} />);
            const input = screen.getByRole('textbox', { name: 'Search' });

            await user.click(input);
            act(() => {
                viewport.height = 800;
                viewport.dispatchEvent(new Event('resize'));
            });

            expect(screen.getByRole('button', { name: 'Remove details' })).toBeDefined();
            expect(screen.getByRole('textbox', { name: 'Search' })).toBe(input);
            expect(document.activeElement).toBe(input);
        });

        it('does not collapse when focus is outside the toolbar', async () => {
            stubViewport(400);
            const user = await openHost(
                <Host overrides={{ toolbar: TOOLBAR }}>
                    <button type="button">Flat half</button>
                </Host>,
            );

            await user.click(screen.getByRole('button', { name: 'Flat half' }));

            expect(screen.getByRole('button', { name: 'Remove details' })).toBeDefined();
        });

        it('does not collapse when the viewport is zoomed, not shrunk by a keyboard', async () => {
            stubViewport(400, 2);
            const user = await openHost(<Host overrides={{ toolbar: TOOLBAR }} />);

            await user.click(screen.getByRole('textbox', { name: 'Search' }));

            expect(screen.getByRole('button', { name: 'Remove details' })).toBeDefined();
        });

        it('never collapses a sheet with no toolbar, so its footer stays with a keyboard open', async () => {
            stubViewport(400);
            const user = await openHost(
                <Host>
                    <input aria-label="Ingredient" />
                </Host>,
            );

            await user.click(screen.getByRole('textbox', { name: 'Ingredient' }));

            expect(screen.getByRole('button', { name: 'Remove details' })).toBeDefined();
        });

        it('tracks the visible height while a keyboard is open, and clears it after', async () => {
            const viewport = stubViewport(400);

            await openHost(<Host />);
            expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-visible-height')).toBe('400px');

            act(() => {
                viewport.height = 800;
                viewport.dispatchEvent(new Event('resize'));
            });

            expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-visible-height')).toBe('');
        });

        /**
         * E2 I5 — the sheet sits inside the VISIBLE box, not the whole window. From 640 px it followed the visible
         * height but stayed centred on the window, so a keyboard hid 100 to 199 px of it (157 px on an upright iPad).
         */
        it('publishes the visible top with the height while a keyboard is open, and clears both after', async () => {
            const viewport = stubViewport(400, 1, 157);

            await openHost(<Host />);
            expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-visible-top')).toBe('157px');

            act(() => {
                viewport.height = 800;
                viewport.offsetTop = 0;
                viewport.dispatchEvent(new Event('resize'));
            });

            expect(screen.getByRole('dialog').style.getPropertyValue('--sheet-visible-top')).toBe('');
        });

        // CL-394: from `sm` only a dialog centres, on the visible box's centre; a sheet stays on the box's foot.
        it('pins the top to the visible box below sm, and centres a dialog in the visible box from sm', async () => {
            const user = await openHost(<Host overrides={{ size: 'full' }} />);

            const classes = screen.getByRole('dialog').className.split(/\s+/u);

            // Below sm the full-screen sheet starts where the visible box starts, which follows an iOS pan.
            expect(classes).toContain('top-[var(--sheet-visible-top,0px)]');
            expect(classes).not.toContain('top-0');
            expect(classes).not.toContain('sm:-translate-y-1/2');

            await user.keyboard('{Escape}');
            cleanup();
            await openHost(<Host overrides={{ presentation: 'dialog' }} />);

            const dialog = screen.getByRole('dialog').className.split(/\s+/u);

            // From sm the centre is the visible box's centre; with no keyboard the fallbacks give the window's 50%.
            expect(dialog).toContain('sm:top-[calc(var(--sheet-visible-top,0px)+var(--sheet-visible-height,100%)/2)]');
            expect(dialog).not.toContain('sm:top-1/2');
            expect(dialog).toContain('sm:-translate-y-1/2');
        });
    });
});
