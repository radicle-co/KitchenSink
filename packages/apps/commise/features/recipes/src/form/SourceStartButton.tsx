/**
 * @module @commise/features-recipes/form — `SourceStartButton` (web): a ghost button hugging its label at the start of the
 * column, for the Source row's commands. The native leaf is `./SourceStartButton.native.tsx`.
 */
import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { SourceStartButtonProps } from './sourceRowProps.js';

/**
 * A ghost button at the start of the column.
 *
 * @componentKind render
 */
export const SourceStartButton: FC<SourceStartButtonProps> = ({ label, onPress }) => (
    <div>
        <Button variant="ghost" onPress={onPress}>
            {label}
        </Button>
    </div>
);
