import { Icon } from '@commise/ui/icon';
import type { FC } from 'react';

/**
 * The photo of a card that cannot name its recipe.
 *
 * @componentKind render
 */
export const ResumeCardNoPhoto: FC = () => (
    <div aria-hidden="true" className="flex h-32 items-center justify-center bg-surface-muted text-ink-muted">
        <Icon name="image" size={48} />
    </div>
);
