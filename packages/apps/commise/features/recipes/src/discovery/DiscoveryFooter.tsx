'use client';

/**
 * @module @commise/features-recipes/discovery — the web footer of a Discover card (`docs/design/uiOverhaul/buildSpec.md`
 * §4.1): a 20 px avatar disc, "@handle" on one line (or "From {source}" for an imported recipe with no author), and a
 * 44 px Save a copy icon button at the end.
 *
 * The button's state is the copy's (`useSaveCopy`): the glyph fills while a copy is being made and stays filled once it
 * exists, a press while saving or saved sends nothing, and a failure unfills it and says so in an inline alert under the
 * row. It is `aria-disabled` rather than `disabled` while saving or saved, so it stays in the tab order and a keyboard
 * cook who just pressed it does not lose their place.
 *
 * It holds no state and sends nothing; the card lifts it above its link (`RecipeCard`'s `footer` slot).
 */
import { fillTemplate } from '@commise/i18n';
import { initialsPxOf } from '@commise/ui/avatar-initials';
import { useMessages } from '@commise/i18n/react';
import { Icon } from '@commise/ui/icon';
import { FOCUS_RING_CLASS } from '@commise/ui/focus-ring';
import { TOUCH_TARGET_CLASS } from '@commise/ui/touch-target';
import { PRESS_FILL_CLASS } from '@commise/ui/surface-tone';
import type { FC } from 'react';

import { recipeActionMessages } from '../actions/messages.js';
import { bylineInitial, bylineOf } from '../byline/bylineOf.js';
import { bylineText } from '../byline/bylineText.js';
import { bylineMessages } from '../byline/messages.js';
import { discoveryMessages } from './messages.js';
import type { DiscoveryFooterProps } from './model.js';

/** The 44 px icon button. A busy or finished copy keeps the focus ring: the control is inert, not gone. */
const BUTTON =
    `inline-flex ${TOUCH_TARGET_CLASS.fixed} shrink-0 items-center justify-center rounded-full ${PRESS_FILL_CLASS.pointer} focus-visible:outline-none ` +
    FOCUS_RING_CLASS.offset;

/**
 * @componentKind render
 */
export const DiscoveryFooter: FC<DiscoveryFooterProps> = ({
    title,
    authorUsername,
    authorDisplayName,
    sourceAttribution,
    avatar,
    state,
    onSave,
}) => {
    const copy = useMessages(recipeActionMessages).saveCopy;
    const discovery = useMessages(discoveryMessages);
    const bylineCopy = useMessages(bylineMessages);
    const byline = bylineOf({
        ...(authorUsername === undefined ? {} : { username: authorUsername }),
        ...(authorDisplayName === undefined ? {} : { displayName: authorDisplayName }),
        ...(sourceAttribution === undefined ? {} : { sourceAttribution }),
    });
    const initial = avatar === 'shown' ? bylineInitial(byline) : undefined;
    const inert = state.kind === 'saving' || state.kind === 'saved';
    const name = fillTemplate(
        state.kind === 'saving' ? copy.saving : state.kind === 'saved' ? copy.done : copy.button,
        { title },
    );
    const by =
        byline.kind === 'source'
            ? fillTemplate(discovery.attribution, { source: byline.attribution })
            : bylineText(byline, bylineCopy, 'standalone');

    return (
        <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
                {initial === undefined ? null : (
                    <span
                        aria-hidden="true"
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-selected-fill font-semibold text-action-text"
                        style={{ fontSize: initialsPxOf(20) }}
                    >
                        {initial}
                    </span>
                )}
                <span className="min-w-0 flex-1 truncate text-meta text-ink-muted">{by}</span>
                <button
                    type="button"
                    aria-label={name}
                    aria-disabled={inert || undefined}
                    aria-busy={state.kind === 'saving' || undefined}
                    onClick={() => {
                        if (!inert) {
                            onSave();
                        }
                    }}
                    className={`${BUTTON} ${inert ? 'text-action-text' : 'text-ink-muted hover:text-ink'}`}
                >
                    <Icon name="copyPlus" size={24} filled={inert} />
                </button>
            </div>
            {state.kind === 'failed' ? (
                <p role="alert" className="text-meta text-danger-text">
                    {copy.failed}
                </p>
            ) : null}
        </div>
    );
};
