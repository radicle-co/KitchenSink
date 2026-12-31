/**
 * @module cookingLoadingFrame — the loading frame of cooking mode, drawn while the recipe is read and while the kept
 * session answers the start.
 */
import { exitOf } from './cookingCopy.js';
import { CookingFrame } from './CookingFrame.native.js';
import { CookingLoading } from './CookingLoading.native.js';
import { CookingNav } from './CookingNav.native.js';
import { CookingTopBar } from './CookingTopBar.native.js';
import type { LoadingPhase } from './loadingPhase.js';
import type { CookingMessages } from './messages.js';

/** The disabled pair's handler while loading: a disabled control is never pressed. */
const noop = (): void => undefined;

/** What {@link loadingFrame} draws from. */
interface LoadingFrameInput {
    readonly copy: CookingMessages;
    readonly phase: Exclude<LoadingPhase, 'slow'>;
    readonly narrow: boolean;
    readonly onLeave: () => void;
}

/** The loading frame: Exit live, the place muted, Back and Next drawn and disabled, the skeleton in the body. Pure. */
export const loadingFrame = ({ copy, phase, narrow, onLeave }: LoadingFrameInput) => (
    <CookingFrame
        busy
        topBar={
            <CookingTopBar
                exit={exitOf(copy.top, onLeave)}
                place={{ text: copy.loading.place, tone: 'muted' }}
                narrow={narrow}
            />
        }
        body={<CookingLoading phase={phase} label={copy.loading.label} />}
        foot={{
            actions: (
                <CookingNav
                    disabled
                    narrow={narrow}
                    back={{ label: copy.nav.back, onPress: noop }}
                    forward={{ label: copy.nav.next, onPress: noop, tone: 'quiet' }}
                />
            ),
        }}
    />
);
