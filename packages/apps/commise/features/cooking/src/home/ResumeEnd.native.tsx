import { Button } from '@commise/ui/button';
import { nativeButtonLabel } from '@commise/ui/button-chrome';
import { useCardWidth } from '@commise/ui/card-strip';
import { useTextScale } from '@commise/ui/text';
import type { FC } from 'react';

import { BESIDE_BUTTON } from './resumeCardStyles.native.js';
import type { ResumeEndProps } from './resumeCardProps.js';

/**
 * "End this session", or "End session" where that does not fit the card (D213).
 *
 * @componentKind render
 */
export const ResumeEnd: FC<ResumeEndProps> = ({ full, short, lastShort, shortSpoken, ...button }) => {
    const label = nativeButtonLabel([full, short, lastShort], (useCardWidth() ?? 0) - BESIDE_BUTTON, useTextScale(), {
        icon: false,
        outlined: true,
    });

    return (
        <Button variant="secondary" accessibilityLabel={label === full ? full : shortSpoken} {...button}>
            {label}
        </Button>
    );
};
