/**
 * @module page/dockProps — what the dock, its buttons and the end view are handed, the same on web and native.
 */
import type { SurfaceTone } from '@commise/ui/surface-tone';
import type { IconName } from '@commise/ui/icon';
import type { ReactNode } from 'react';

import type { CookingAction, CookingDoneProps } from '../cookingViewProps.js';

interface DockAction extends CookingAction {
    readonly icon?: IconName;
}

interface PrimaryDockAction extends DockAction {
    /** Why the action is offered, as its accessible description (a notice's body). */
    readonly description?: string;
    /** The label where the full one has no row of its own. It is the spoken name too, unless one is given. */
    readonly shortLabel?: string;
}

export interface CookingDockActionsProps {
    /** The quiet button, first: Back, or "Cook it again". */
    readonly quiet: DockAction;
    /** The button for the step forward, last, on the reach side. */
    readonly primary: PrimaryDockAction;
    /** Whether both buttons wait. */
    readonly disabled?: boolean;
}

export interface CookingDockProps {
    /** The surface the dock is: amber where a one-row dock holds a ringing bar. */
    readonly ground: Extract<SurfaceTone, 'paperRaised' | 'ringing'>;
    /** The ground behind its round corners beyond a desktop's recipe column: the page's white unless given. */
    readonly beyond?: 'paperCalm' | 'readingGround';
    /** `bare` where the timer section pads itself and reaches the edges. */
    readonly edges?: 'padded' | 'bare';
    /** A bare dock's direction. A padded dock takes its own from the page. */
    readonly flow?: 'column' | 'row';
    /** The most the dock takes while the section is open. */
    readonly maxHeight?: number | undefined;
    readonly children: ReactNode;
}

export interface CookingDockFootProps {
    readonly start: number;
    readonly end: number;
    /** The space between the section's rows and what stands here (px). */
    readonly top: number;
    readonly flow?: 'column' | 'row';
    readonly children: ReactNode;
}

export interface CookingDockSectionProps {
    /** It takes the room beside the buttons. */
    readonly fill: boolean;
    readonly children: ReactNode;
}

/** A notice's words, as `CookingStateNotice` says them. */
export interface CookingStateNoticeProps {
    readonly title: string;
    readonly body?: string;
}

/** The words of the end page's parts: Done's, and a notice's. */
export interface CookingEndProps extends Pick<CookingDoneProps, 'title' | 'screenNote'> {
    /** The sentence under the title. */
    readonly words?: string;
}
