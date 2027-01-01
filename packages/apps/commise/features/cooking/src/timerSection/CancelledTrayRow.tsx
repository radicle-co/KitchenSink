import { Button } from '@commise/ui/button';
import type { FC } from 'react';

import type { CancelledTrayRowProps } from './sectionProps.js';

/**
 * The row of a cancelled timer, in its place, with the way back.
 *
 * @componentKind render
 */
export const CancelledTrayRow: FC<CancelledTrayRowProps> = ({ name, line, spoken, refusal, undo }) => (
    <div className="flex flex-col gap-[8px]">
        <div className="flex items-center gap-[12px]">
            <div role="group" aria-label={spoken} className="flex min-w-0 grow flex-col">
                <span className="break-words text-body-strong text-ink">{name}</span>
                <span className="break-words text-meta text-ink-muted">{line}</span>
            </div>
            <Button
                variant="soft"
                size="mdSnug"
                focusId={undo.focusId}
                accessibilityLabel={undo.accessibilityLabel}
                onPress={undo.onPress}
            >
                {undo.label}
            </Button>
        </div>
        {refusal === undefined ? null : (
            <p role="alert" className="text-meta text-ink">
                {refusal}
            </p>
        )}
    </div>
);
