/**
 * @module home/ResumeCardGone — the name and reason of a gone recipe.
 *
 * @pattern Compound Component — its parts nest as plain children
 */
import type { FC } from 'react';

import { NAME, STEP } from './resumeCardClasses.js';

/**
 * The name and reason of a card whose recipe is gone.
 *
 * @componentKind orchestration
 */
export const ResumeCardGone: FC<{ readonly name: string; readonly line: string }> = ({ name, line }) => (
    <div className="mx-[10px] mt-3">
        <h3 className={NAME}>{name}</h3>
        <p className={STEP}>{line}</p>
    </div>
);
