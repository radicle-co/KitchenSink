/** The props the web and native page parts share. */
import type { ReadingSpan } from '@kitchensink/cooking-core';
import type { ReactNode } from 'react';

import type { ComingStepView, ComingView, NowLine } from './pageView.js';

export interface StepWordsProps {
    /** The line, as the cook wrote it. */
    readonly text: string;
    /** Where the line names a time, in the text. */
    readonly time?: ReadingSpan | undefined;
    /** The type style the words are drawn in. */
    readonly typeRole: 'stepText' | 'body' | 'meta';
}

/** A part whose margin follows the recipe: ten steps or more need room for two digits (D192). */
export interface StepMarginProps {
    /** The recipe's steps. */
    readonly stepCount: number;
}

export interface NowStepProps extends StepMarginProps {
    /** The region's name: the place. */
    readonly label: string;
    /** Absent for a step of several lines: its tick boxes stand in the number's margin. */
    readonly number?: number;
    readonly children: ReactNode;
}

export interface NowStepTextProps extends StepMarginProps {
    /** The line of the current step. */
    readonly line: NowLine;
}

export interface NowStepLineProps extends NowStepTextProps {
    /** Ticks or unticks the line. */
    readonly onToggle: () => void;
}

export interface PreviousStepProps extends StepMarginProps {
    /** The step before the current one. */
    readonly step: ComingStepView;
}

export interface ServingsNoteProps {
    /** What the step says about the servings. */
    readonly note: string;
}

export interface ComingStepsProps extends StepMarginProps {
    /** The steps after the current one. */
    readonly coming: ComingView;
    /** What closes the list at the end of the recipe. */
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

/** The side column: the landmark takes `label`, and the scroller in it another name, so no name is read twice. */
export interface CookingAsideProps extends CookingScrollProps {
    readonly scrollerLabel: string;
}

/** The row of the page: the step's scroller first, then what stands beside it. */
export interface CookingBodyProps {
    readonly children: ReactNode;
}
