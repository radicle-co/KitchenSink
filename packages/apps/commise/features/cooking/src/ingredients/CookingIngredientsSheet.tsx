'use client';

/**
 * @module CookingIngredientsSheet — the cooking ingredients list in the house bottom `Sheet` (L1 and L1w), for web and
 * native alike: the house `Sheet` and the list each resolve to their own platform leaf, so this one file serves both.
 * The sheet's title row draws the title and the × close, named `copy.close`; there is no Done (designer's D73). Every
 * close route reaches `onClose`, because the host answers by changing `open`.
 *
 * @platform shared
 */
import { Sheet } from '@commise/ui/sheet';
import type { FC } from 'react';

import { CookingIngredientsList } from './CookingIngredientsList.js';
import { COOKING_SHEET_TITLE_FOCUS_ID } from '../cookingFocusIds.js';
import type { CookingIngredientsSheetProps } from './cookingIngredientsFrameProps.js';

/**
 * The ingredients sheet, on web and native.
 *
 * @componentKind render
 */
export const CookingIngredientsSheet: FC<CookingIngredientsSheetProps> = ({
    open,
    hidden,
    onClose,
    copy,
    view,
    ...commands
}) => (
    <Sheet
        open={open}
        held={hidden}
        onOpenChange={(next) => {
            if (!next) {
                onClose();
            }
        }}
        title={view.title}
        titleFocusId={COOKING_SHEET_TITLE_FOCUS_ID}
        closeLabel={copy.close}
        size="full"
    >
        <CookingIngredientsList view={view} copy={copy} {...commands} />
    </Sheet>
);
