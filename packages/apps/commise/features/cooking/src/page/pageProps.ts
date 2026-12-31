/** The props the web and native page parts share. */
import type { ReadingSpan } from '@kitchensink/cooking-core';
import type { ReactNode } from 'react';

import type { ComingStepView, ComingView, NowLine } from './pageView.js';

export interface StepWordsProps {
    readonly text: string;
    readonly time?: ReadingSpan | undefined;
    readonly typeRole: 'stepText' | 'body' | 'meta';
}

export interface NowStepProps {
    /** The region's name: the place. */
    readonly label: string;
    /** Absent for a step of several lines: its tick boxes stand in the number's margin. */
    readonly number?: number;
    readonly children: ReactNode;
}

export interface NowStepTextProps {
    readonly line: NowLine;
}

export interface NowStepLineProps extends NowStepTextProps {
    readonly onToggle: () => void;
}

export interface PreviousStepProps {
    readonly step: ComingStepView;
}

export interface ServingsNoteProps {
    readonly note: string;
}

export interface ComingStepsProps {
    readonly coming: ComingView;
    readonly lastWords?: string | undefined;
}

export interface CookingPageProps {
    /** Whether the recipe is still loading. */
    readonly busy?: boolean;
    readonly children: ReactNode;
}

/** A scroller of the page: the recipe's words, or the ingredients column. */
export interface CookingScrollProps {
    /** The scroller's name. */
    readonly label: string;
    readonly children: ReactNode;
}
