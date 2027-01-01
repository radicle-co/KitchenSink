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
    /** The surface the dock is. A ringing timer adds its own tone with the timers section. */
    readonly ground: Extract<SurfaceTone, 'paperRaised'>;
    /** The ground behind its round corners beyond a desktop's recipe column: the page's white unless given. */
    readonly beyond?: 'paperCalm' | 'readingGround';
    readonly children: ReactNode;
}

export type CookingEndProps = CookingDoneProps;
