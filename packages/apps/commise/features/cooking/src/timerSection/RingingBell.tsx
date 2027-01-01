import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

/**
 * The bell on the amber: a dark circle with the glyph in it.
 *
 * @componentKind render
 */
export const RingingBell: FC = () => (
    <span className="flex size-[48px] shrink-0 items-center justify-center rounded-full bg-on-ringing text-on-ringing-fill">
        <Icon name="bell" />
    </span>
);
