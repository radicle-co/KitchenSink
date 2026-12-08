/**
 * The web version history (build spec §6.6), REWRITTEN for slice 6. Rows newest first, each "Version 12 · Edited 2 days
 * ago", "Changed: …" and a ⋯ menu — Preview · Restore this version · Compare with current. Compare is per row against
 * the current version, so the two-version checkbox selection is gone (its coverage moved to `compare.test.ts`, which
 * pins the per-row diff). The current version is marked and offers neither restore nor compare. Empty: the clock
 * glyph, "No earlier versions yet", the explanation and Back to recipe.
 *
 * Pinned back bar: with a way back the list sits in the `PushedPageFrame`, so Back is in the bar below 840 and the header's
 * eyebrow from 840. jsdom has no stylesheet, so the classes that carry the breakpoint are asserted (`pinnedBackBar.ts`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { makeRecipeVersion, makeSnapshot } from '../__fixtures__/index.js';
import { RecipeVersionList } from '../RecipeVersionList.js';
import type { RecipeVersionListWebProps } from '../history.js';
import { recipeVersionMessages } from '../messages.js';
import { formatVersionTimestamp } from '../timeFormat.js';

const { versionList } = recipeVersionMessages.en;

afterEach(cleanup);

const NOW = '2026-04-12T09:00:00.000Z';

function renderList(overrides: Partial<RecipeVersionListWebProps> = {}) {
    const props: RecipeVersionListWebProps = {
        versions: [],
        currentVersion: 1,
        restoringVersion: null,
        onRestore: vi.fn(),
        now: NOW,
        recipeTitle: 'Slow-roasted lamb',
        ...overrides,
    };
    render(<RecipeVersionList {...props} />);

    return props;
}

/** {@link renderList}, with the container so a test can look at the bar's markup. */
function renderListIn(overrides: Partial<RecipeVersionListWebProps>) {
    const props: RecipeVersionListWebProps = {
        versions: [],
        currentVersion: 1,
        restoringVersion: null,
        onRestore: vi.fn(),
        now: NOW,
        recipeTitle: 'Slow-roasted lamb',
        ...overrides,
    };

    return render(<RecipeVersionList {...props} />);
}

const threeVersions = [
    makeRecipeVersion({
        versionNumber: 1,
        createdAt: '2026-04-01T09:00:00.000Z',
        snapshot: makeSnapshot({ title: 'A' }),
    }),
    makeRecipeVersion({
        versionNumber: 2,
        createdAt: '2026-04-05T09:00:00.000Z',
        snapshot: makeSnapshot({ title: 'B' }),
    }),
    makeRecipeVersion({
        versionNumber: 3,
        createdAt: '2026-04-10T09:00:00.000Z',
        snapshot: makeSnapshot({ title: 'C' }),
    }),
];

describe('RecipeVersionList (web) — chrome', () => {
    // Every page ends 48 below its last block (`pb-12`), one end padding for every page (designer ruling 2026-11-01,
    // `nativeBoards/designAnswers.md`). It was `pb-10`, 40, which is off the spacing scale.
    it('ends 48 below its last block, like every page', () => {
        renderList();
        const classes = (document.querySelector('.max-w-list') as HTMLElement).className.split(' ');

        expect(classes).toContain('pb-12');
        expect(classes.filter((name) => /(^|:)(pb|py|p)-/u.test(name) && name !== 'pb-12')).toEqual([]);
    });

    it('titles the page "Version history" with the recipe as its subtitle, in every state', () => {
        renderList();

        expect(screen.getByRole('heading', { level: 1, name: versionList.heading })).toBeTruthy();
        expect(screen.getByText('Slow-roasted lamb')).toBeTruthy();
    });

    /** The page's only Back: the header's eyebrow (the bar and its frame are the container's). */
    const eyebrowBack = (): HTMLElement => {
        const all = screen.getAllByRole('link', { name: 'Back to recipe', hidden: true });

        expect(all).toHaveLength(1);

        return all[0] as HTMLElement;
    };

    it('offers Back to recipe when the caller wires it', async () => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        renderList({ versions: threeVersions, currentVersion: 3, onBack, backHref: '/en-US/recipes/rec_1' });

        await user.click(eyebrowBack());

        expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('has exactly one Back, the header’s eyebrow, and draws no bar or frame of its own: the container owns them', () => {
        const { container } = renderListIn({
            versions: threeVersions,
            currentVersion: 3,
            onBack: vi.fn(),
            backHref: '/en-US/recipes/rec_1',
        });

        eyebrowBack();
        expect(container.querySelector('[data-condensed]')).toBeNull();
        expect(container.querySelector('[data-pushed-page]')).toBeNull();
    });

    it('names the eyebrow’s parent for the recipe', () => {
        renderList({ versions: threeVersions, currentVersion: 3, onBack: vi.fn(), backHref: '/en-US/recipes/rec_1' });

        expect(eyebrowBack().textContent).toBe('Slow-roasted lamb');
    });

    it('falls back to “Recipe”, the parent’s name, and never to the control’s own label, without a title', () => {
        render(
            <RecipeVersionList
                versions={threeVersions}
                currentVersion={3}
                onRestore={vi.fn()}
                now={NOW}
                onBack={vi.fn()}
                backHref="/en-US/recipes/rec_1"
            />,
        );

        expect(eyebrowBack().textContent).toBe(versionList.recipeParent);
        expect(eyebrowBack().textContent).not.toBe(versionList.backToRecipe);
    });

    it('draws no bar and no frame without a way back', () => {
        renderList({ versions: threeVersions, currentVersion: 3 });

        expect(document.querySelector('[data-pushed-page]')).toBeNull();
    });
});

describe('RecipeVersionList (web) — empty state', () => {
    it('says there are no earlier versions yet, why, and offers the way back', async () => {
        const user = userEvent.setup();
        const onBack = vi.fn();
        renderList({ onBack });

        expect(screen.getByRole('heading', { name: 'No earlier versions yet' })).toBeTruthy();
        expect(screen.getByText('Each time you save changes, the version before is kept here.')).toBeTruthy();
        expect(screen.queryByRole('listitem')).toBeNull();

        // The empty state's own action, after the header's back link: the last of the two.
        await user.click(screen.getAllByRole('button', { name: 'Back to recipe' }).at(-1) as HTMLElement);
        expect(onBack).toHaveBeenCalled();
    });
});

describe('RecipeVersionList (web) — a recipe with only its current version (D12)', () => {
    // "Version 1 · Current version" under a heading of "Version history" promised a history there was not. With nothing
    // earlier than the current version the page says so, and the way back is the one action.
    it('says there are no earlier versions yet, and lists nothing, when the only version is the current one', () => {
        renderList({ versions: [makeRecipeVersion({ versionNumber: 1 })], currentVersion: 1, onBack: vi.fn() });

        expect(screen.getByRole('heading', { name: 'No earlier versions yet' })).toBeTruthy();
        expect(screen.queryByRole('listitem')).toBeNull();
        expect(screen.queryByText(versionList.currentBadge)).toBeNull();
    });

    it('lists the history as soon as one earlier version exists', () => {
        renderList({
            versions: [makeRecipeVersion({ versionNumber: 1 }), makeRecipeVersion({ versionNumber: 2 })],
            currentVersion: 2,
        });

        expect(screen.queryByRole('heading', { name: 'No earlier versions yet' })).toBeNull();
        expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });
});

describe('RecipeVersionList (web) — rows', () => {
    it('lists the versions newest first, each labelled by its date, with its number and how long ago as the detail', () => {
        renderList({ versions: threeVersions, currentVersion: 3 });

        const rows = screen.getAllByRole('listitem');
        const titles = rows.map((item) => item.querySelector('[data-row-title]')?.textContent);
        const details = rows.map((item) => item.querySelector('[data-row-detail]')?.textContent);

        // Owner 2026-10-13: an entry is labelled by its DATE; its number is a small secondary detail.
        expect(titles).toEqual(threeVersions.map((v) => formatVersionTimestamp(v.createdAt, 'en')).reverse());
        expect(titles.join(' ')).not.toMatch(/Version/u);
        expect(details).toEqual([
            'Version 3 · Edited 2 days ago',
            'Version 2 · Edited 7 days ago',
            'Version 1 · Edited 11 days ago',
        ]);
    });

    it('says what each version changed against the one before, and marks the first', () => {
        renderList({ versions: threeVersions, currentVersion: 3 });

        const [newest, , oldest] = screen.getAllByRole('listitem');

        expect(within(newest as HTMLElement).getByText('Changed: Title')).toBeTruthy();
        expect(within(oldest as HTMLElement).getByText(versionList.initialVersion)).toBeTruthy();
    });

    // D12 (rewritten from "renders the editor handle as plain text"): a row is "Version N · Edited …", what it changed,
    // and ⋯ — build spec §6.6. The editor's handle is the display name (it reads "by @Test coauthor"), and the server's
    // `changeSummary` is raw English ("Updated"), so neither belongs on the row.
    it('draws no editor line and no raw change summary on a row', () => {
        renderList({
            versions: [
                makeRecipeVersion({ versionNumber: 1 }),
                makeRecipeVersion({ versionNumber: 2, editorDisplayName: '<b>chef</b>', changeSummary: 'Updated' }),
            ],
            currentVersion: 2,
        });

        expect(screen.queryByText(/by @/u)).toBeNull();
        expect(screen.queryByText('Updated')).toBeNull();
        expect(screen.queryByText(/<b>chef<\/b>/u)).toBeNull();
    });

    it('says a version saved a moment ago was edited now, never “0 minutes ago”', () => {
        renderList({
            versions: [
                makeRecipeVersion({ versionNumber: 1, createdAt: '2026-04-01T09:00:00.000Z' }),
                makeRecipeVersion({ versionNumber: 2, createdAt: '2026-04-12T08:59:40.000Z' }),
            ],
            currentVersion: 2,
        });

        const [newest] = screen.getAllByRole('listitem');

        expect(newest?.querySelector('[data-row-detail]')?.textContent).toBe('Version 2 · Edited now');
    });

    it('marks the current version and offers it no ⋯ menu — nothing to restore or compare', () => {
        renderList({ versions: threeVersions, currentVersion: 3 });

        const [current] = screen.getAllByRole('listitem');

        expect(within(current as HTMLElement).getByText(versionList.currentBadge)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'More actions for version 3' })).toBeNull();
        expect(screen.getByRole('button', { name: 'More actions for version 2' })).toBeTruthy();
    });
});

describe('RecipeVersionList (web) — the row menu', () => {
    it('offers Preview, Restore this version and Compare with current, each reporting the version', async () => {
        const user = userEvent.setup();
        const onPreview = vi.fn();
        const onCompare = vi.fn();
        const props = renderList({ versions: threeVersions, currentVersion: 3, onPreview, onCompare });

        await user.click(screen.getByRole('button', { name: 'More actions for version 2' }));
        expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
            'Preview',
            'Restore this version',
            'Compare with current',
        ]);
        await user.click(screen.getByRole('menuitem', { name: 'Restore this version' }));
        expect(props.onRestore).toHaveBeenCalledWith(2);

        await user.click(screen.getByRole('button', { name: 'More actions for version 1' }));
        await user.click(screen.getByRole('menuitem', { name: 'Compare with current' }));
        expect(onCompare).toHaveBeenCalledWith(1);

        await user.click(screen.getByRole('button', { name: 'More actions for version 2' }));
        await user.click(screen.getByRole('menuitem', { name: 'Preview' }));
        expect(onPreview).toHaveBeenCalledWith(2);
    });

    it('draws no Preview or Compare entry when the caller wires neither', async () => {
        const user = userEvent.setup();
        renderList({ versions: threeVersions, currentVersion: 3 });

        await user.click(screen.getByRole('button', { name: 'More actions for version 2' }));

        expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Restore this version']);
    });
});

describe('RecipeVersionList (web) — restoring and its failure', () => {
    it('says which version is restoring and makes every row menu unavailable', () => {
        renderList({ versions: threeVersions, currentVersion: 3, restoringVersion: 2 });

        expect(screen.getByRole('status').textContent).toBe('Restoring version 2…');

        for (const trigger of screen.getAllByRole('button', { name: /^More actions for version/u })) {
            expect(trigger.getAttribute('aria-disabled')).toBe('true');
        }
    });

    it('surfaces a failed restore as an alert, never a silent no-op (B17)', () => {
        renderList({ versions: threeVersions, currentVersion: 3, restoreError: { kind: 'generic', versionNumber: 2 } });

        expect(screen.getByRole('alert').textContent).toBe(versionList.restoreGenericError);
    });
});
