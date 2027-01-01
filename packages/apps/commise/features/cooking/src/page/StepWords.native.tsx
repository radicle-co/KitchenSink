/**
 * @module page/StepWords (native) — a step's words as fitted, with the line's time in the accent colour. The parent is
 * the text that holds them.
 */
import type { LineRole } from '@commise/ui/line-fit';
import { Text } from '@commise/ui/text';
import type { FC } from 'react';

import { drawnSpan } from './drawnSpan.js';
import type { StepWordsProps } from './pageProps.js';

/** The cook's line, and the same line with the break points the fit inserted. */
export type NativeStepWordsProps = Omit<StepWordsProps, 'typeRole'> & {
    /** The line with the break points the fit inserted. */
    readonly drawn: string;
    /** The role the fit drew the line in. */
    readonly typeRole: LineRole;
};

/**
 * The words of a line of a step.
 *
 * @componentKind render
 */
export const StepWords: FC<NativeStepWordsProps> = ({ text, drawn, time, typeRole }) => {
    if (time === undefined) {
        return <>{drawn}</>;
    }

    const { start, end } = drawnSpan(text, drawn, time);

    return (
        <>
            {drawn.slice(0, start)}
            <Text typeRole={typeRole} color="$actionText">
                {drawn.slice(start, end)}
            </Text>
            {drawn.slice(end)}
        </>
    );
};
