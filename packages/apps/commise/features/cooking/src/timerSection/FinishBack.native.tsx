import { useBackIntercept } from '@commise/ui/back-intercept';
import type { FC, ReactNode } from 'react';

/**
 * Takes the phone's Back while the Finish question shows: Back closes the question (R31).
 *
 * @pattern Adapter — the phone’s Back as the question’s own Back
 *
 * @componentKind orchestration
 */
export const FinishBack: FC<{ readonly onBack: () => void; readonly children: ReactNode }> = ({ onBack, children }) => {
    useBackIntercept(() => {
        onBack();

        return true;
    });

    return <>{children}</>;
};
