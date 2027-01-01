// @vitest-environment jsdom
/**
 * `eraseElectionParts` (web leaves): which parts each state of the recipe read puts in the erase dialog.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CHIP_REST_FILL_CLASS, surfaceToneClass } from '@commise/ui/surface-tone';
import { eraseElectionParts } from '../eraseElectionParts.js';
import { EraseLockedLine } from '../EraseLockedLine.js';
import { EraseChoiceBox } from '../EraseChoiceBox.js';
import { EraseChoicePanel } from '../EraseChoicePanel.js';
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
    disabled = false,
    lockedLine = null,
}: {
    election: EraseElection;
    onToggleRecipe?: (id: string) => void;
    disabled?: boolean;
    lockedLine?: string | null;
}) => <>{eraseElectionParts({ election, selectedRecipeIds: [], onToggleRecipe, disabled, lockedLine })}</>;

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

describe('eraseElectionParts (web) — why a recipe cannot be kept', () => {
    const rows = (count: number) =>
        Array.from({ length: count }, (_, index) => makeDonatableRecipe({ id: `r${index}`, title: `Recipe ${index}` }));
    const blocked = (
        deleted: Extract<EraseElection, { state: 'complete' }>['deleted'],
        noneKeepable?: true,
    ): EraseElection => ({
        state: 'complete',
        offered: [],
        deleted,
        ...(noneKeepable === undefined ? {} : { noneKeepable }),
    });
    const FIXABLE_ONE =
        'You haven’t said where it’s from. If you wrote it, you can keep it: before you erase your data, open it and make it public.';
    const FIXABLE_MANY =
        'You haven’t said where these are from. If you wrote one, you can keep it: before you erase your data, open it and make it public.';
    const UNSAID_MANY = 'You haven’t said where these are from, so they can’t be public.';
    const NONE = 'None of your private recipes can be kept as they are.';

    it.each([
        ['unsaidFixable', FIXABLE_ONE, FIXABLE_MANY],
        ['unsaid', 'You haven’t said where it’s from, so it can’t be public.', UNSAID_MANY],
        [
            'source',
            'It was saved with a source, such as a web page or a book, so it can’t be public.',
            'These were saved with a source, such as a web page or a book, so they can’t be public.',
        ],
        [
            'fromPerson',
            'You said that it’s from another person, so it can’t be public.',
            'You said that these are from another person, so they can’t be public.',
        ],
        ['other', 'It can’t be public.', 'These can’t be public.'],
    ] as const)('says the %s sentence for one and for two', (reason, one, many) => {
        render(<Parts election={blocked([{ reason, recipes: rows(1) }])} />);
        expect(screen.getByText(one)).toBeTruthy();
        cleanup();

        render(<Parts election={blocked([{ reason, recipes: rows(2) }])} />);
        expect(screen.getByText(many)).toBeTruthy();
    });

    it('says none of the private recipes can be kept, and not that there are none', () => {
        render(<Parts election={blocked([{ reason: 'unsaidFixable', recipes: rows(1) }], true)} />);

        expect(screen.getByText(NONE)).toBeTruthy();
        expect(screen.queryByText(erase.donateEmpty)).toBeNull();
        expect(screen.getByText('Recipe 0')).toBeTruthy();
    });

    it('keeps today’s line when no private recipe is among the deleted ones', () => {
        render(<Parts election={blocked([{ reason: 'hidden', recipes: rows(1) }])} />);

        expect(screen.getByText(erase.donateEmpty)).toBeTruthy();
        expect(screen.queryByText(NONE)).toBeNull();
    });

    it('drops the promise into one group while the choice is locked, and gives it back after', () => {
        const election = blocked([
            { reason: 'unsaidFixable', recipes: rows(1) },
            { reason: 'unsaid', recipes: [makeDonatableRecipe({ id: 'd', title: 'Draft' })] },
            { reason: 'source', recipes: [makeDonatableRecipe({ id: 's', title: 'Stew' })] },
        ]);
        const view = render(<Parts election={election} />);
        expect(screen.getByText(FIXABLE_ONE)).toBeTruthy();

        view.rerender(<Parts election={election} disabled />);
        expect(screen.queryByText(FIXABLE_ONE)).toBeNull();
        expect(screen.getAllByText(UNSAID_MANY)).toHaveLength(1);
        expect(screen.getByText('Recipe 0')).toBeTruthy();
        expect(screen.getByText('Draft')).toBeTruthy();
        expect(screen.getByText('3 recipes can’t be kept as they are.')).toBeTruthy();

        view.rerender(<Parts election={election} />);
        expect(screen.getByText(FIXABLE_ONE)).toBeTruthy();
        expect(screen.queryByText(UNSAID_MANY)).toBeNull();
    });
});

describe('eraseElectionParts (web) — the locked choice', () => {
    const whole: EraseElection = {
        state: 'complete',
        offered: [makeDonatableRecipe({ id: 'a', title: 'Ramen' })],
        deleted: [],
    };
    it('draws no sentence while the choice is open', () => {
        render(<Parts election={whole} />);

        expect(screen.queryByText(erase.donateLocked)).toBeNull();
    });

    it('holds the rows from the press, before there is a sentence', () => {
        render(<Parts election={whole} disabled />);

        expect(screen.getByRole('checkbox').getAttribute('aria-disabled')).toBe('true');
        expect(screen.queryByText(erase.donateLocked)).toBeNull();
    });

    it('puts the sentence over the same rows: none is drawn anew', () => {
        const { rerender } = render(<Parts election={whole} disabled />);
        const row = screen.getByRole('checkbox');

        rerender(<Parts election={whole} disabled lockedLine={erase.donateLocked} />);

        expect(screen.getByRole('checkbox')).toBe(row);
        expect(screen.getByText(erase.donateLocked).compareDocumentPosition(row)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
    });

    it('is a group from the start, which the sentence describes once it is there', () => {
        const { rerender } = render(<Parts election={whole} />);
        const group = screen.getByRole('group', { name: erase.donateHeading });

        expect(group.hasAttribute('aria-describedby')).toBe(false);

        rerender(<Parts election={whole} disabled lockedLine={erase.donateLocked} />);

        expect(document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
            erase.donateLocked,
        );
    });
});

describe('EraseLockedLine (web)', () => {
    it('sizes its lock in rem, so the lock grows with its sentence', () => {
        const { container } = render(<EraseLockedLine line={erase.donateLocked} />);

        expect(container.querySelector('svg')?.style.width).toBe('1.25rem');
    });
});

describe('EraseChoicePanel (web) — free and locked', () => {
    const classesOf = (surface: 'plain' | 'chip'): string =>
        render(<EraseChoicePanel surface={surface}>x</EraseChoicePanel>).container.firstElementChild?.className ?? '';

    it('is nothing to see while the choice is free and a filled panel once it is locked', () => {
        expect(classesOf('plain')).toBe('flex flex-col');
        cleanup();
        expect(classesOf('chip').split(' ')).toEqual(
            expect.arrayContaining(['rounded-lg', 'p-[14px]', ...CHIP_REST_FILL_CLASS.split(' ')]),
        );
    });
});

describe('EraseChoiceBox (web) — free and locked', () => {
    const classesOf = (surface: 'plain' | 'chip'): string =>
        render(<EraseChoiceBox surface={surface}>x</EraseChoiceBox>).container.firstElementChild?.className ?? '';

    it('is nothing to see while the choice is free and a paper card once it is locked', () => {
        expect(classesOf('plain')).toBe('flex flex-col');
        cleanup();
        expect(classesOf('chip').split(' ')).toEqual(
            expect.arrayContaining([
                'rounded-md',
                'px-[14px]',
                'py-1.5',
                'shadow-sm',
                ...surfaceToneClass('paper').split(' '),
            ]),
        );
    });
});
