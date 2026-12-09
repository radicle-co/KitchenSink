/**
 * @module @commise/features-recipes — native notice for a failed save of the library's grid/list choice
 * (render). Mirrors `ViewSaveFailedNotice.tsx`: the view has already gone back to what it was, and this says so.
 */
import { useMessages } from '@commise/i18n/react';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { recipeMessages } from '../messages.js';

/**
 * Says the cook's grid/list choice was not saved; the view has already gone back to what it was. An alert, so it is
 * announced without moving focus. The host renders it only while the save is failed.
 *
 * @returns The notice.
 * @componentKind render
 */
export const ViewSaveFailedNotice: FC = () => {
    const { list } = useMessages(recipeMessages);

    return (
        <Text role="alert" typeRole="meta" color="$dangerText" paddingHorizontal="$4">
            {list.viewSaveFailed}
        </Text>
    );
};
