import { Button } from '@commise/ui/button';
import { nativeButtonLabel } from '@commise/ui/button-chrome';
import { useCardWidth } from '@commise/ui/card-strip';
import { useTextScale } from '@commise/ui/text';
import type { FC } from 'react';

import { BESIDE_BUTTON } from './resumeCardStyles.native.js';
import type { ResumeNavigation } from './resumeCardProps.js';

/**
 * "Continue cooking", or "Continue" where that does not fit the card.
 *
 * @componentKind render
 */
export const ResumeContinue: FC<
    ResumeNavigation & { readonly accessibilityLabel: string; readonly full: string; readonly short: string }
> = ({ accessibilityLabel, full, short, onPress }) => {
    const label = nativeButtonLabel([full, short], (useCardWidth() ?? 0) - BESIDE_BUTTON, useTextScale(), {
        icon: true,
        outlined: false,
    });

    return (
        <Button
            icon="chevronRight"
            iconPlacement="end"
            width="fill"
            accessibilityLabel={accessibilityLabel}
            onPress={onPress}
        >
            {label}
        </Button>
    );
};
