/**
 * @module @commise/features-account/danger/eraseElectionParts — the parts of the erase dialog's election for each
 * state of the recipe read. Both app hosts nest what this returns in the dialog.
 *
 * It is a function and not a component: a component would choose its subtree from a prop
 * (`docs/CODING_STANDARDS.md` §11.1). The leaves resolve to web or native at bundle time, so one file serves both.
 *
 * @pattern Visitor — an exhaustive switch over the read's discriminated union
 */
import type { ReactElement } from 'react';

import { EraseDeletedRecipes } from './EraseDeletedRecipes.js';
import { EraseDonateList } from './EraseDonateList.js';
import { EraseDonateSection } from './EraseDonateSection.js';
import { EraseRecipesFailed } from './EraseRecipesFailed.js';
import { EraseRecipesWait } from './EraseRecipesWait.js';
import type { DonateListProps, EraseElection } from './model.js';

/** What the parts are drawn from. */
type EraseElectionPartsInput = Omit<DonateListProps, 'recipes'> & { readonly election: EraseElection };

/** The body of the donate section. Pure. */
function donateBodyOf({ election, selectedRecipeIds, onToggleRecipe }: EraseElectionPartsInput): ReactElement {
    switch (election.state) {
        case 'loading':
            return (
                <EraseRecipesWait
                    loaded={election.loaded}
                    {...(election.total === undefined ? {} : { total: election.total })}
                />
            );
        case 'failed':
            return <EraseRecipesFailed />;
        case 'complete':
            return (
                <EraseDonateList
                    recipes={election.offered}
                    selectedRecipeIds={selectedRecipeIds}
                    onToggleRecipe={onToggleRecipe}
                />
            );

        default: {
            const unreachable: never = election;

            return unreachable;
        }
    }
}

/**
 * The donate section with the body for the read's state, then the deleted block once the list is whole. The section
 * is the same element in every state, so it is not drawn anew when the read ends. Pure.
 *
 * @param input - The election, the ticked ids and the toggle.
 * @returns The elements to nest in `AccountEraseDialog`.
 */
export function eraseElectionParts(input: EraseElectionPartsInput): ReactElement {
    const { election } = input;

    return (
        <>
            <EraseDonateSection>{donateBodyOf(input)}</EraseDonateSection>
            {election.state === 'complete' ? <EraseDeletedRecipes groups={election.deleted} /> : null}
        </>
    );
}
