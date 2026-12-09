'use client';

/**
 * @module @commise/features-recipes/versions — the SETTLED version history, composed once for web and mobile
 * (`docs/design/uiOverhaul/buildSpec.md` §6.6): the version list, the Preview modal and the Compare sheet over one
 * {@link useRecipeVersions} session.
 *
 * Every piece it draws is a leaf pair that resolves per platform — plain `.tsx` with no native twin. The app keeps what
 * differs — the read boundary and its loading and failed states, the pinned-back-bar frame, and the way back: web hands the
 * list `onBack` and `backHref` (`RecipeVersionListWebProps`), for the header's eyebrow; native passes none, because its
 * screen's bar owns Back in every state.
 *
 * @pattern Composite — the list, the preview and the compare over one session
 */
import type { FC } from 'react';

import { PrivateFoodsRefusalSheet } from '../editor/PrivateFoodsRefusalSheet.js';
import { RecipeVersionList } from './RecipeVersionList.js';
import { useRecipeVersions } from './useRecipeVersions.js';
import { VersionCompareView } from './VersionCompareView.js';
import { VersionPreviewModal } from './VersionPreviewModal.js';

/** Props for {@link RecipeVersionsView}. */
export interface RecipeVersionsViewProps {
    /** The recipe whose history to show. */
    readonly recipeId: string;
    /** Back to the recipe, drawn in the list's header; absent draws none. */
    readonly onBack?: () => void;
    /** Web: the recipe's address, so a modified click on Back still works. */
    readonly backHref?: string;
    /** Open a food's page, from the refusal a restore can meet. Web opens a new tab; native pushes the page. */
    readonly onOpenFood?: (foodId: string) => void;
}

/**
 * @componentKind orchestration
 */
export const RecipeVersionsView: FC<RecipeVersionsViewProps> = ({ recipeId, onBack, backHref, onOpenFood }) => {
    const { list, preview, compare, privateFoods } = useRecipeVersions({
        recipeId,
        ...(onOpenFood === undefined ? {} : { onOpenFood }),
    });

    return (
        <>
            <RecipeVersionList
                {...list}
                {...(onBack === undefined ? {} : { onBack })}
                {...(backHref === undefined ? {} : { backHref })}
            />
            <VersionPreviewModal {...preview} />
            <VersionCompareView {...compare} />
            {privateFoods === undefined ? null : (
                <PrivateFoodsRefusalSheet
                    open
                    door="restore"
                    canGoPrivate={false}
                    onSendAsPrivate={() => undefined}
                    {...privateFoods}
                />
            )}
        </>
    );
};
