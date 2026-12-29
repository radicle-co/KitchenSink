// @vitest-environment jsdom
/**
 * `eraseElectionParts` (web leaves): which parts each state of the recipe read puts in the erase dialog.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { eraseElectionParts } from '../eraseElectionParts.js';
import { accountDangerMessages } from '../messages.js';
import type { EraseElection } from '../model.js';
import { makeDonatableRecipe } from '../__fixtures__/index.js';

afterEach(cleanup);

const { erase } = accountDangerMessages.en;
const complete: EraseElection = {
    state: 'complete',
    offered: [makeDonatableRecipe({ id: 'a', title: 'Ramen' })],
    deleted: [{ reason: 'hidden', recipes: [makeDonatableRecipe({ id: 'b', title: 'Miso Soup' })] }],
};

const ignoreToggle = (): void => undefined;

const Parts = ({
    election,
    onToggleRecipe = ignoreToggle,
}: {
    election: EraseElection;
    onToggleRecipe?: (id: string) => void;
}) => <>{eraseElectionParts({ election, selectedRecipeIds: [], onToggleRecipe, disabled: false, lockedLine: null })}</>;

describe('eraseElectionParts (web)', () => {
    it.each<[string, EraseElection]>([
        ['loading', { state: 'loading', loaded: 0 }],
        ['failed', { state: 'failed' }],
    ])('while %s it offers no recipe and draws no deleted block', (_state, election) => {
        render(<Parts election={election} />);

        expect(screen.getByRole('heading', { name: erase.donateHeading })).toBeTruthy();
        expect(screen.queryByRole('checkbox')).toBeNull();
        expect(screen.queryByText(erase.deletedHeading)).toBeNull();
    });

    it('draws the loading wait, with no count before the total is known', () => {
        render(<Parts election={{ state: 'loading', loaded: 0 }} />);

        expect(screen.getByText(erase.recipesLoadingLabel)).toBeTruthy();
        expect(screen.queryByRole('progressbar')).toBeNull();
    });

    it('draws how far the read is once the total is known', () => {
        render(<Parts election={{ state: 'loading', loaded: 1, total: 3 }} />);

        expect(screen.getByText('1 of 3')).toBeTruthy();
    });

    it('draws the failed line', () => {
        render(<Parts election={{ state: 'failed' }} />);

        expect(screen.getByText(erase.recipesError)).toBeTruthy();
    });

    it('draws the offered recipes, reports a tick, and lists the deleted ones', async () => {
        const onToggleRecipe = vi.fn();
        render(<Parts election={complete} onToggleRecipe={onToggleRecipe} />);

        await userEvent.setup().click(screen.getByRole('checkbox', { name: 'Ramen' }));

        expect(onToggleRecipe).toHaveBeenCalledWith('a');
        expect(screen.getByText(erase.deletedHeading)).toBeTruthy();
        expect(screen.getByText('Miso Soup')).toBeTruthy();
    });

    it('keeps the same section while the read ends, so focus inside it is not lost', () => {
        const { rerender } = render(<Parts election={{ state: 'loading', loaded: 0 }} />);
        const heading = screen.getByRole('heading', { name: erase.donateHeading });

        rerender(<Parts election={complete} />);

        expect(screen.getByRole('heading', { name: erase.donateHeading })).toBe(heading);
    });
});
