// @vitest-environment jsdom
/**
 * The web recipe card's three variants (`docs/design/uiOverhaul/buildSpec.md` §4.1) and the invariants every variant
 * keeps: the card is ONE control named by its title, the cover is decoration, an absent difficulty or rating is never
 * fabricated, the surface is a level-1 card and never glass (owner ruling D12), and colour comes from roles (D15).
 *
 * ⚠️ REWRITTEN for slice 4 of the UI overhaul. The card used to be one arrangement in a frosted-glass shell, wrapped in
 * `PressScale`, with tag chips and a coloured difficulty pill. D12 takes glass off cards, §4.1 splits the card into
 * grid / row / compact, and the card's control is now a stretched link (or button) inside the title, so nothing is
 * nested in it. The old glass assertions are deleted with the glass; the absent-state and naming assertions are kept.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocaleProvider } from '@commise/i18n/react';
import { RecipeDifficulty, RecipeStatus, RecipeVisibility } from '@kitchensink/recipe-core';

import { makeRecipe } from '../../__fixtures__/index.js';
import type { CardVariant } from '../cardVariant.js';
import { recipeMessages } from '../../messages.js';
import { toRecipeCardModel } from '../model.js';
import { RecipeCard } from '../RecipeCard.js';
import { COVER_CHIP_INSET, COVER_CHIP_PADDING } from '../coverChip.js';

afterEach(cleanup);

const model = (over: Parameters<typeof makeRecipe>[0] = {}) => toRecipeCardModel(makeRecipe(over));
const renderCard = (ui: React.ReactElement) => render(<LocaleProvider locale="en">{ui}</LocaleProvider>);
const VARIANTS: readonly CardVariant[] = ['grid', 'row', 'compact'];

describe.each(VARIANTS)('RecipeCard (web, %s) — what every variant keeps', (variant) => {
    it('names the card by its title, and shows the title as a heading', () => {
        renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={model({ title: 'Herb Risotto' })} />);

        expect(screen.getByRole('article', { name: 'Herb Risotto' })).toBeTruthy();
        expect(screen.getByRole('heading', { level: 3, name: 'Herb Risotto' })).toBeTruthy();
    });

    it.each([2, 3] as const)(
        'draws the title at the heading level it is told (%s), so the outline has no skipped level',
        (level) => {
            renderCard(<RecipeCard variant={variant} headingLevel={level} recipe={model({ title: 'Herb Risotto' })} />);

            expect(screen.getByRole('heading', { level, name: 'Herb Risotto' })).toBeTruthy();
            expect(screen.queryAllByRole('heading')).toHaveLength(1);
        },
    );

    it('keeps the cover photo out of the accessibility tree, so the title is said once', () => {
        const { container } = renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                recipe={model({ coverPhotoUrl: 'https://cdn/x.jpg', ratingCount: 0 })}
            />,
        );

        expect(container.querySelector('img[src="https://cdn/x.jpg"]')?.getAttribute('alt')).toBe('');
        expect(screen.queryAllByRole('img').filter((node) => node.tagName === 'IMG')).toHaveLength(0);
    });

    it('names the PRO badge for a premium recipe, and draws none otherwise', () => {
        const { unmount } = renderCard(
            <RecipeCard headingLevel={3} variant={variant} recipe={model({ usesPremiumCapability: true })} />,
        );

        expect(screen.getByLabelText('Pro recipe')).toBeTruthy();
        unmount();

        renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={model({ usesPremiumCapability: false })} />);

        expect(screen.queryByLabelText('Pro recipe')).toBeNull();
    });

    it('is inert with no onSelect and no href: no link and no button', () => {
        renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={model({ title: 'Herb Risotto' })} />);

        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('with an href, is ONE link named by the title, and hands a plain click to onSelect', () => {
        const onSelect = vi.fn();
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                recipe={model({
                    id: 'rec_42',
                    title: 'Herb Risotto',
                    status: RecipeStatus.PUBLISHED,
                    visibility: RecipeVisibility.PUBLIC,
                })}
                href="/en/recipes/rec_42"
                onSelect={onSelect}
            />,
        );

        const links = screen.getAllByRole('link');
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveProperty('textContent', 'Herb Risotto');
        expect(links[0]?.getAttribute('href')).toBe('/en/recipes/rec_42');

        const plain = fireEvent.click(links[0]!, { button: 0 });

        expect(plain, 'a plain click is taken over').toBe(false);
        expect(onSelect).toHaveBeenCalledWith('rec_42');
    });

    it('leaves a modified click to the browser (open in a new tab)', () => {
        const onSelect = vi.fn();
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                recipe={model({ id: 'rec_42' })}
                href="/en/recipes/rec_42"
                onSelect={onSelect}
            />,
        );

        const followed = fireEvent.click(screen.getByRole('link'), { button: 0, metaKey: true });

        expect(followed, 'the browser keeps the click').toBe(true);
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('with onSelect and no href, is ONE button named by the title', () => {
        const onSelect = vi.fn();
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                recipe={model({
                    id: 'rec_7',
                    title: 'Pasta',
                    status: RecipeStatus.PUBLISHED,
                    visibility: RecipeVisibility.PUBLIC,
                })}
                onSelect={onSelect}
            />,
        );

        const buttons = screen.getAllByRole('button');
        expect(buttons).toHaveLength(1);

        fireEvent.click(screen.getByRole('button', { name: 'Pasta' }));

        expect(onSelect).toHaveBeenCalledWith('rec_7');
    });

    it('is a level-1 card in roles — paper, a divider hairline — and never glass (D12)', () => {
        renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={model({ title: 'Herb Risotto' })} />);
        const card = screen.getByRole('article', { name: 'Herb Risotto' });

        expect(card.className).toContain('bg-paper');
        expect(card.className).toContain('border-line-divider');
        expect(card.className).not.toMatch(/glass|backdrop/u);
        expect(card.style.backdropFilter).toBe('');
        expect(card.getAttribute('data-card-variant')).toBe(variant);
    });
});

describe.each(VARIANTS)('RecipeCard (web, %s) — the fields no card shows (designAnswers.md, 2026-11-02)', (variant) => {
    const loaded = model({
        title: 'Herb Risotto',
        servings: 4,
        cuisine: 'Italian',
        tags: ['vegan', 'quick'],
        currentVersion: 9,
        totalTimeMinutes: 35,
        difficulty: RecipeDifficulty.MEDIUM,
        coverPhotoUrl: undefined,
    });

    it('draws no servings, cuisine, tags, version or cover time chip', () => {
        const { container } = renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                recipe={loaded}
                showEdited
                nutrition={<span>520 cal</span>}
            />,
        );

        expect(screen.queryByText(/Serves/u)).toBeNull();
        expect(screen.queryByLabelText('Serves 4')).toBeNull();
        expect(screen.queryByText('Italian')).toBeNull();
        expect(screen.queryByText(/vegan/u)).toBeNull();
        expect(screen.queryByText(/v9/u)).toBeNull();
        expect(container.querySelector('[class*="bg-photo-chip"] .tabular-nums')).toBeNull();
    });

    it('draws no difficulty badge: no meter, and the word is plain text', () => {
        const { container } = renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={loaded} />);

        expect(container.querySelector('[data-meter-dot]')).toBeNull();
        const word = screen.queryByText('Medium');

        if (variant === 'compact') {
            // The compact tile's brief line (time, calories) carries no difficulty.
            expect(word).toBeNull();
        } else {
            expect(word?.className ?? '').not.toContain('truncate');
            expect(word?.parentElement?.className ?? '').not.toContain('border');
        }
    });
});

describe('RecipeCard (web, grid) — the full CR-002 card', () => {
    it('lays out four rows (cover, title, meta line, last line), so the subgrid can align them across a grid row', () => {
        renderCard(<RecipeCard headingLevel={3} variant="grid" recipe={model({ title: 'Herb Risotto', tags: [] })} />);

        expect(screen.getByRole('article', { name: 'Herb Risotto' }).children).toHaveLength(4);
    });

    it('chips the cover with the status only, and says the total time in hours and minutes on the meta line', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="grid"
                recipe={model({ status: RecipeStatus.DRAFT, totalTimeMinutes: 330 })}
            />,
        );

        expect(screen.getByText('Draft')).toBeTruthy();
        const time = screen.getByText('5 h 30 min');
        expect(time.closest('[class*="bg-photo-chip"]')).toBeNull();
    });

    it('draws a published public recipe with no status chip on its cover', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="grid"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC })}
            />,
        );

        expect(screen.queryByText('Draft')).toBeNull();
        expect(screen.queryByText('Private')).toBeNull();
    });

    it('says the stated difficulty as a word beside its meter, and draws nothing when none was stated', () => {
        const { unmount } = renderCard(
            <RecipeCard headingLevel={3} variant="grid" recipe={model({ difficulty: RecipeDifficulty.MEDIUM })} />,
        );

        expect(screen.getByText(/Medium/u)).toBeTruthy();
        unmount();

        renderCard(<RecipeCard headingLevel={3} variant="grid" recipe={model({ difficulty: undefined })} />);

        for (const word of ['Easy', 'Medium', 'Hard']) {
            expect(screen.queryByText(word)).toBeNull();
        }
    });

    it('names a rated recipe’s star and figure as one unit', () => {
        renderCard(
            <RecipeCard headingLevel={3} variant="grid" recipe={model({ averageRating: 4.75, ratingCount: 12 })} />,
        );

        const rating = screen.getByRole('img', { name: 'Rated 4.8 out of 5, 12 ratings' });
        expect(rating.textContent).toBe('★\u00A04.8\u00A0(12)');
    });

    it('says an unrated recipe has no ratings, and draws no stars', () => {
        renderCard(<RecipeCard headingLevel={3} variant="grid" recipe={model({ ratingCount: 0 })} />);

        expect(screen.getByText(/No ratings yet/u)).toBeTruthy();
        expect(screen.queryByRole('img', { name: /Rated/u })).toBeNull();
    });

    it('renders the nutrition slot on the meta line', () => {
        renderCard(<RecipeCard headingLevel={3} variant="grid" recipe={model()} nutrition={<span>612 cal</span>} />);

        expect(screen.getByText('612 cal')).toBeTruthy();
    });

    it('renders no nutrition item at all when the slot is absent', () => {
        renderCard(<RecipeCard headingLevel={3} variant="grid" recipe={model({ cuisine: undefined })} />);

        expect(screen.queryByText(/cal/u)).toBeNull();
    });

    it('puts only the timestamp in the footer, with no version', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="grid"
                recipe={model({
                    currentVersion: 12,
                    createdAt: '2020-01-01T00:00:00.000Z',
                    updatedAt: '2020-01-02T00:00:00.000Z',
                })}
            />,
        );

        expect(screen.getByText(/^Edited /u)).toBeTruthy();
    });
});

describe('RecipeCard (web, row) — the list row', () => {
    it('names the time on its meta line', () => {
        renderCard(<RecipeCard headingLevel={3} variant="row" recipe={model({ totalTimeMinutes: 45, servings: 4 })} />);

        expect(screen.getByText('45 min')).toBeTruthy();
    });

    it('orders the title, then the meta line (with the difficulty word), then the status line', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ title: 'Herb Risotto', totalTimeMinutes: 35, difficulty: RecipeDifficulty.MEDIUM })}
            />,
        );
        const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const title = screen.getByRole('heading', { name: 'Herb Risotto' });
        const meta = screen.getByText('35 min').closest('p') as HTMLElement;
        const status = screen.getByText(/^Created |^Edited /u);

        expect(meta.textContent).toContain('Medium');
        expect(before(title, meta)).toBe(true);
        expect(before(meta, status)).toBe(true);
    });

    // REWRITTEN (UI Designer ruling, 2026-11-03): a public recipe shows no status mark, and a glyph alone is never a status.
    it('draws a published private recipe’s status as a pill with its word', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE })}
            />,
        );

        expect(screen.getByText('Private')).toBeTruthy();
        expect(screen.queryByRole('img', { name: 'Private' })).toBeNull();
    });

    it('draws a published public recipe with no status mark', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC })}
            />,
        );

        expect(screen.queryByText('Public')).toBeNull();
        expect(screen.queryByRole('img', { name: 'Public' })).toBeNull();
    });

    it('draws a draft as the Draft badge, never its visibility', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.DRAFT, visibility: RecipeVisibility.PUBLIC })}
            />,
        );

        expect(screen.getByText('Draft')).toBeTruthy();
        expect(screen.queryByRole('img', { name: 'Public' })).toBeNull();
    });

    it('drops the tags and the version — the only variant that drops fields', () => {
        renderCard(
            <RecipeCard headingLevel={3} variant="row" recipe={model({ tags: ['vegan'], currentVersion: 9 })} />,
        );

        expect(screen.queryByText('vegan')).toBeNull();
        expect(screen.queryByText(/v9/u)).toBeNull();
    });
});

// #558 (A11Y1 PR-B): at 200 percent text (a 32 px root) the row keeps its whole status badge. The row's lengths are rem, so
// the thumbnail is the one fixed length, the text column keeps a minimum, and the row wraps when the column cannot have it.
describe('RecipeCard (web, row) — the row at large text (#558)', () => {
    const rowOf = (over: Parameters<typeof model>[0] = {}, trailing?: React.ReactNode) => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE, ...over })}
                {...(trailing === undefined ? {} : { trailing })}
            />,
        );

        return screen.getByRole('article');
    };

    it('draws the thumbnail at a fixed 80 px, so it does not grow with the root text size', () => {
        const thumbnail = rowOf().querySelector('img')?.closest('.shrink-0') as HTMLElement;

        expect(thumbnail.className).toContain('size-[80px]');
        expect(thumbnail.className).not.toContain('size-20');
        expect(thumbnail.className).toContain('shrink-0');
    });

    it('gives the text column a minimum of 7em that never exceeds the row, and lets it take the free width', () => {
        rowOf();
        const text = screen.getByRole('heading', { name: 'Weeknight Pasta' }).parentElement as HTMLElement;

        expect(text.className).toContain('min-w-[min(7em,100%)]');
        expect(text.className).toContain('flex-1');
    });

    it('wraps the cover and the text together, so the text stacks under the cover when its minimum does not fit', () => {
        const article = rowOf();
        const cover = article.querySelector('img')?.closest('.shrink-0') as HTMLElement;
        const text = screen.getByRole('heading', { name: 'Weeknight Pasta' }).parentElement as HTMLElement;

        expect(cover.parentElement).toBe(text.parentElement);
        expect(text.parentElement?.className).toContain('flex-wrap');
    });

    it('keeps a trailing control outside the wrapping box, at the top end beside the thumbnail', () => {
        const article = rowOf({}, <button type="button">More actions</button>);
        const trailing = article.querySelector('[data-card-trailing]') as HTMLElement;
        const text = screen.getByRole('heading', { name: 'Weeknight Pasta' }).parentElement as HTMLElement;
        const wrap = text.parentElement as HTMLElement;

        expect(trailing.parentElement).toBe(wrap.parentElement);
        expect(wrap.contains(trailing)).toBe(false);
        expect(trailing.className).toContain('items-start');
    });

    it('wraps a row note and never cuts it with an ellipsis, so "Added by you" is read whole at any size', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC })}
                note={<span>Added by you</span>}
            />,
        );
        const note = screen.getByText('Added by you').closest('p') as HTMLElement;

        expect(note.className).not.toContain('truncate');
        expect(note.className).not.toMatch(/line-clamp|whitespace-nowrap|text-ellipsis/u);
    });

    it('lets a public row’s lone timestamp wrap whole: with no badge to protect, its line is not a clipping one-line box', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC })}
            />,
        );
        const line = screen.getByText(/^Created |^Edited /u).parentElement as HTMLElement;

        expect(line.className).not.toContain('overflow-hidden');
        expect(line.className).not.toMatch(/\bh-\[/u);
    });

    it('lets the timestamp drop whole: it is last on the one-line row and is never cut with an ellipsis', () => {
        rowOf();
        const stamp = screen.getByText(/^Created |^Edited /u);
        const line = stamp.parentElement as HTMLElement;

        expect(line.lastElementChild).toBe(stamp);
        expect(stamp.className).not.toContain('truncate');
        // Beside a badge it must not wrap inside itself: it moves to the hidden second line whole, never shows half.
        expect(stamp.className).toContain('whitespace-nowrap');
    });
});

describe('RecipeCard (web, compact) — Home below 960', () => {
    it('has no rating, cuisine or version: its meta line is the time, then the calories', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="compact"
                recipe={model({ averageRating: 4, ratingCount: 3, cuisine: 'Thai', currentVersion: 4 })}
            />,
        );

        expect(screen.queryByRole('img', { name: /Rated/u })).toBeNull();
        expect(screen.queryByText('Thai')).toBeNull();
        expect(screen.queryByText(/^v4/u)).toBeNull();
    });

    it('keeps the draft status chip on its cover (homeCardsA §4)', () => {
        renderCard(<RecipeCard headingLevel={3} variant="compact" recipe={model({ status: RecipeStatus.DRAFT })} />);

        expect(screen.getByText('Draft')).toBeTruthy();
    });
});

describe('RecipeCard (web) — a custom arrangement', () => {
    it('renders the parts a surface arranges, inside the card', () => {
        renderCard(
            <RecipeCard headingLevel={3} recipe={model({ title: 'Soup', ratingCount: 0 })}>
                <RecipeCard.Title />
                <RecipeCard.Meta />
            </RecipeCard>,
        );
        const card = screen.getByRole('article', { name: 'Soup' });

        expect(within(card).getByText(/No ratings yet/u)).toBeTruthy();
        expect(card.getAttribute('data-card-variant')).toBe('custom');
    });

    it('refuses a part rendered outside a card', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        expect(() => renderCard(<RecipeCard.Title />)).toThrow(/inside a <RecipeCard>/u);
    });
});

describe('RecipeCard (web) — slots for a surface’s own controls', () => {
    const footerButton = (onPress: () => void) => (
        <button type="button" onClick={onPress}>
            Save a copy of Herb Risotto
        </button>
    );

    it.each(['grid', 'compact'] as const)(
        'draws a %s footer inside the card, with its control OUTSIDE the card’s link',
        (variant) => {
            const onSelect = vi.fn();
            const onCopy = vi.fn();
            renderCard(
                <RecipeCard
                    headingLevel={3}
                    variant={variant}
                    recipe={model({
                        id: 'rec_1',
                        title: 'Herb Risotto',
                        status: RecipeStatus.PUBLISHED,
                        visibility: RecipeVisibility.PUBLIC,
                    })}
                    href="/en/recipes/rec_1"
                    onSelect={onSelect}
                    footer={footerButton(onCopy)}
                />,
            );
            const card = screen.getByRole('article', { name: 'Herb Risotto' });
            const control = within(card).getByRole('button', { name: 'Save a copy of Herb Risotto' });
            const link = within(card).getByRole('link', { name: 'Herb Risotto' });

            expect(link.contains(control)).toBe(false);

            fireEvent.click(control);

            expect(onCopy).toHaveBeenCalledOnce();
            expect(onSelect).not.toHaveBeenCalled();
        },
    );

    it('lifts the footer’s control above the link’s stretched hit area, so a press reaches it', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="compact"
                recipe={model({ title: 'Herb Risotto' })}
                href="/en/recipes/x"
                footer={footerButton(vi.fn())}
            />,
        );
        const control = screen.getByRole('button', { name: 'Save a copy of Herb Risotto' });

        expect(control.closest('[data-card-footer]')?.className).toContain('relative');
        expect(control.closest('[data-card-footer]')?.className).toContain('z-10');
    });

    it('replaces the own-recipe footer (version and timestamp) in the grid card’s sixth row', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="grid"
                recipe={model({ title: 'Herb Risotto', currentVersion: 12 })}
                footer={<span>@braise.club</span>}
            />,
        );
        const card = screen.getByRole('article', { name: 'Herb Risotto' });

        expect(within(card).getByText('@braise.club')).toBeTruthy();
        expect(within(card).queryByText(/v12/u)).toBeNull();
    });

    it('draws a row’s note inside the link’s text and its trailing control outside the link', () => {
        const onMenu = vi.fn();
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="row"
                recipe={model({ title: 'Herb Risotto' })}
                href="/en/recipes/x"
                note={<span>Added by you</span>}
                trailing={
                    <button type="button" onClick={onMenu}>
                        More actions for Herb Risotto
                    </button>
                }
            />,
        );
        const card = screen.getByRole('article', { name: 'Herb Risotto' });
        const menu = within(card).getByRole('button', { name: 'More actions for Herb Risotto' });

        expect(within(card).getByText('Added by you')).toBeTruthy();
        expect(within(card).getByRole('link').contains(menu)).toBe(false);

        fireEvent.click(menu);

        expect(onMenu).toHaveBeenCalledOnce();
    });

    it('draws nothing extra when no slot is given', () => {
        const { container } = renderCard(
            <RecipeCard headingLevel={3} variant="grid" recipe={model({ title: 'Herb Risotto' })} />,
        );

        expect(container.querySelector('[data-card-footer]')).toBeNull();
    });
});

describe('RecipeCard (web, grid) — cover chips', () => {
    // REWRITTEN for the designer's ruling (2026-11-03, designAnswers.md bdb2403cb), which reverses W-08's half-cover cap:
    // the chip takes its content width, its word never truncates, a second chip moves whole to the next line, and a chip
    // wider than the cover drops its glyph and keeps the word.
    describe('the status chip takes its content width and never clips its word (designer ruling 2026-11-03)', () => {
        const draftAndPro = () =>
            renderCard(
                <RecipeCard
                    headingLevel={3}
                    variant="grid"
                    recipe={model({ status: RecipeStatus.DRAFT, usesPremiumCapability: true })}
                />,
            );
        const classesOf = (node: HTMLElement) => node.className.split(/\s+/u);

        it('has no half-cover cap: the chip may be as wide as the row it sits in', () => {
            draftAndPro();
            const chip = screen.getByText('Draft').parentElement as HTMLElement;

            expect(classesOf(chip)).toContain('max-w-full');
            expect(classesOf(chip)).not.toContain('max-w-1/2');
        });

        it('does not truncate the word', () => {
            draftAndPro();

            expect(classesOf(screen.getByText('Draft'))).not.toContain('truncate');
        });

        it('lays the word before the glyph in a reversed, wrapping, clipped line, so a chip too wide drops the glyph and keeps the word', () => {
            draftAndPro();
            const chip = screen.getByText('Draft').parentElement as HTMLElement;

            expect(classesOf(chip)).toEqual(
                expect.arrayContaining(['flex-row-reverse', 'flex-wrap', 'overflow-hidden']),
            );
            expect(chip.firstElementChild).toBe(screen.getByText('Draft'));
        });

        it('reads its insets and padding from coverChip.ts, not from classes that repeat the numbers', () => {
            draftAndPro();
            const chip = screen.getByText('Draft').parentElement as HTMLElement;
            const row = chip.parentElement as HTMLElement;

            expect(row.style.top).toBe(`${String(COVER_CHIP_INSET)}px`);
            expect(row.style.left).toBe(`${String(COVER_CHIP_INSET)}px`);
            expect(row.style.right).toBe(`${String(COVER_CHIP_INSET)}px`);
            expect(chip.style.paddingLeft).toBe(`${String(COVER_CHIP_PADDING)}px`);
            expect(chip.style.paddingRight).toBe(`${String(COVER_CHIP_PADDING)}px`);
            expect(classesOf(row)).not.toEqual(expect.arrayContaining(['inset-x-2']));
            expect(classesOf(chip)).not.toContain('px-2');
        });

        it('keeps the status chip and PRO in one wrapping row, so the second moves whole to the next line', () => {
            draftAndPro();
            const row = (screen.getByText('Draft').parentElement as HTMLElement).parentElement as HTMLElement;

            expect(classesOf(row)).toContain('flex-wrap');
            expect(row.contains(screen.getByLabelText('Pro recipe'))).toBe(true);
        });
    });
});

// Designer ruling (2026-11-02): the Recipes phone grid is the compact tile in size, but it KEEPS the "Edited" footer line,
// because a Recipes sort may not be by recency. Only Home drops it. So the compact tile carries the line when it is asked
// for (`showEdited`), and Home, which does not ask, stays the cover and the title.
describe("RecipeCard (web, compact) — the Edited line is the surface's choice", () => {
    const edited = {
        currentVersion: 1,
        createdAt: '2020-01-01T00:00:00.000Z',
        updatedAt: '2020-01-02T00:00:00.000Z',
    } as const;

    it('shows "Edited …" under the title when the surface asks for it (a Recipes tile)', () => {
        renderCard(<RecipeCard headingLevel={3} variant="compact" showEdited recipe={model(edited)} />);

        expect(screen.getByText(/^Edited /u)).toBeTruthy();
    });

    it('shows no Edited line when it does not (a Home tile)', () => {
        renderCard(<RecipeCard headingLevel={3} variant="compact" recipe={model(edited)} />);

        expect(screen.queryByText(/Edited/u)).toBeNull();
    });

    it('says "Created …" for a recipe never edited, and still on one line', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="compact"
                showEdited
                recipe={model({ createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z' })}
            />,
        );

        expect(screen.getByText(/^Created /u)).toBeTruthy();
    });

    it('lets a surface footer replace it, as in the grid (a card has one last line)', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant="compact"
                showEdited
                recipe={model(edited)}
                footer={<span>@braise.club</span>}
            />,
        );

        expect(screen.queryByText(/Edited/u)).toBeNull();
        expect(screen.getByText('@braise.club')).toBeTruthy();
    });
});

// Designer ruling (2026-11-03): the status chips sit over the cover and never push the cover letter down.
describe.each(['grid', 'compact'] as const)(
    'RecipeCard (web, %s) — the chips are an overlay on the cover',
    (variant) => {
        it('lays the Draft chip over the cover, out of its flow', () => {
            renderCard(
                <RecipeCard
                    headingLevel={3}
                    variant={variant}
                    recipe={model({ title: 'Herb Risotto', status: RecipeStatus.DRAFT, coverPhotoUrl: undefined })}
                />,
            );
            const cover = screen.getByText('H').closest('[aria-hidden="true"]')?.parentElement as HTMLElement;
            const chip = screen.getByText('Draft');
            const overlay = chip.closest('.absolute') as HTMLElement;

            expect(cover.children).toHaveLength(1);
            expect(cover.contains(chip)).toBe(false);
            expect(overlay.parentElement).toBe(cover.parentElement);
        });
    },
);

// hiddenViews AE6: Hidden is not the quiet case on any arrangement, and it draws the eye-off glyph beside its word.
describe.each(VARIANTS)('RecipeCard (web, %s) — the Hidden chip (hiddenViews AE6)', (variant) => {
    const hidden = (over: Parameters<typeof makeRecipe>[0] = {}) =>
        model({
            status: RecipeStatus.PUBLISHED,
            visibility: RecipeVisibility.PUBLIC,
            hiddenReason: 'heldSource',
            ...over,
        });

    it('shows the Hidden word once, with the eye-off glyph beside it, and no Public mark', () => {
        renderCard(<RecipeCard headingLevel={3} variant={variant} recipe={hidden()} />);

        const word = screen.getByText(recipeMessages.en.card.hiddenBadge);

        expect(word.parentElement?.querySelector('svg.lucide-eye-off')).not.toBeNull();
        expect(screen.queryByText('Public')).toBeNull();
    });

    it('shows Hidden for a reason this version does not know, and for `other`', () => {
        const { unmount } = renderCard(
            <RecipeCard headingLevel={3} variant={variant} recipe={hidden({ hiddenReason: 'other' })} />,
        );

        expect(screen.getByText(recipeMessages.en.card.hiddenBadge)).toBeTruthy();
        unmount();
        renderCard(
            <RecipeCard headingLevel={3} variant={variant} recipe={hidden({ hiddenReason: 'fromTheFuture' })} />,
        );
        expect(screen.getByText(recipeMessages.en.card.hiddenBadge)).toBeTruthy();
    });

    it('keeps Public quiet with no reason, and shows Private (not Hidden) for a private recipe with a stale reason', () => {
        const { unmount } = renderCard(
            <RecipeCard headingLevel={3} variant={variant} recipe={hidden({ hiddenReason: undefined })} />,
        );

        expect(screen.queryByText(recipeMessages.en.card.hiddenBadge)).toBeNull();
        unmount();
        renderCard(
            <RecipeCard headingLevel={3} variant={variant} recipe={hidden({ visibility: RecipeVisibility.PRIVATE })} />,
        );
        expect(screen.queryByText(recipeMessages.en.card.hiddenBadge)).toBeNull();
        expect(screen.getByText('Private')).toBeTruthy();
    });
});

// A11Y1 #555 (AE4): the card's link, or its button, is named "<title>, <status word>"; a public card by its title alone.
describe.each(VARIANTS)('RecipeCard (web, %s) — the accessible name carries the status (A11Y1 AE4)', (variant) => {
    const cases = [
        ['draft', { status: RecipeStatus.DRAFT }, 'Weeknight pad thai, Draft'],
        [
            'private',
            { status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PRIVATE },
            'Weeknight pad thai, Private',
        ],
        [
            'hidden',
            { status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC, hiddenReason: 'heldSource' },
            'Weeknight pad thai, Hidden',
        ],
        ['public', { status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC }, 'Weeknight pad thai'],
    ] as const;

    it.each(cases)("names a %s card's link", (_label, over, name) => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                href="/recipes/r1"
                recipe={model({ title: 'Weeknight pad thai', ...over })}
            />,
        );

        expect(screen.getByRole('link', { name })).toBeTruthy();
    });

    it.each(cases)("names a %s card's button", (_label, over, name) => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                onSelect={vi.fn()}
                recipe={model({ title: 'Weeknight pad thai', ...over })}
            />,
        );

        expect(screen.getByRole('button', { name })).toBeTruthy();
    });

    it('says the same word the badge draws, for every status', () => {
        for (const [, over] of cases.slice(0, 3)) {
            renderCard(
                <RecipeCard
                    headingLevel={3}
                    variant="row"
                    href="/recipes/r1"
                    recipe={model({ title: 'Weeknight pad thai', ...over })}
                />,
            );
            const badge = screen
                .getAllByText(/^(Draft|Private|Hidden)$/u)
                .filter((node) => node.closest('a') === null)[0];

            expect(screen.getByRole('link').textContent).toContain(`, ${badge.textContent}`);
            cleanup();
        }
    });

    it('keeps the article named by the title alone and leaves the badge in the tree', () => {
        renderCard(
            <RecipeCard
                headingLevel={3}
                variant={variant}
                href="/recipes/r1"
                recipe={model({ title: 'Weeknight pad thai', status: RecipeStatus.DRAFT })}
            />,
        );

        expect(screen.getByRole('article', { name: 'Weeknight pad thai' })).toBeTruthy();
        expect(screen.getAllByText('Draft').some((node) => node.closest('[aria-hidden="true"]') === null)).toBe(true);
    });
});
