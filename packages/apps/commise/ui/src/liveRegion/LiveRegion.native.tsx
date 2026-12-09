/**
 * @module @commise/ui/live-region — visible text whose appearance and changes are SPOKEN, on both platforms
 * (React Native only).
 *
 * ⛔ ONE CHANNEL PER PLATFORM, NEVER BOTH. Android speaks a text node carrying `accessibilityLiveRegion` on its
 * own. iOS has no live region at all, so a failure alert or a progress caption that only set that prop was
 * SILENT to VoiceOver users; iOS is given an imperative announcement instead. Owning that choice here means no
 * caller can forget iOS, and none can make Android speak twice by adding the announcement too.
 *
 * A render leaf — `props → Text` — apart from the one imperative announcement iOS requires, which is
 * external-system synchronisation and lives in an effect.
 *
 * ⚠️ Mount it BEFORE there is anything to say (empty `children`) wherever the message can change or appear later:
 * Android announces a CHANGE to a live region it already holds, and a region that mounts with its text is not
 * reliably spoken there. An empty message is silent on both platforms and takes no layout space.
 *
 * `visuallyHidden` is for a message the screen already shows another way. It is never laid out, and on iOS its node
 * is hidden from VoiceOver, which hears the announcement and would otherwise find the same words again as an
 * invisible swipe stop. On Android the node IS the channel, so it stays exposed: the cost there is that swipe stop.
 *
 * ⚠️ Not for text that screen-reader FOCUS is moved onto — that text is read by the focus move, and a live
 * region on it would read it twice.
 *
 * With an `occurrence`, two such regions are mounted and the message moves to the other one at each change of it
 * (`useOccurrenceSlot`, R8), so the same text said again is a change from empty on a region that already exists:
 * Android speaks it, and iOS announces it.
 *
 * @pattern Adapter over the platform live-region channels — Android live region, iOS imperative announcement,
 *     never both
 */
import { useDeferredValue, useEffect, useState, type FC } from 'react';
import { AccessibilityInfo, Platform, Text } from 'react-native';

import { visuallyHidden as visuallyHiddenStyle } from '../accessibility/visuallyHidden.native.js';
import type { LiveRegionProps } from './props.js';
import { LiveRegionText } from './LiveRegionText.native.js';
import { useOccurrenceSlot } from './useOccurrenceSlot.js';
import { FONT_SCALE_CAP } from '../text/fontScaleCap.js';

/** One mounted region: the platform channel for one message. */
const Region: FC<Omit<LiveRegionProps, 'occurrence'>> = ({
    children,
    politeness,
    style,
    typeRole,
    tone,
    visuallyHidden = false,
}) => {
    // Whether this message REPLACES one the region was already saying — derived during render from the previous
    // render's message (React's "store information from previous renders" state pattern, not a ref).
    const [previousMessage, setPreviousMessage] = useState(children);
    const [supersedesOwn, setSupersedesOwn] = useState(false);

    if (children !== previousMessage) {
        setPreviousMessage(children);
        setSupersedesOwn(previousMessage !== '');
    }

    useEffect(() => {
        // An always-mounted region is empty until there is something to say; announcing '' is a blip, not speech.
        if (Platform.OS !== 'ios' || children === '') {
            return;
        }

        // `queue` (iOS-only): a polite message waits behind current speech; an assertive one interrupts it. A polite
        // message that replaces the region's OWN previous one interrupts too, so rapid changes (a stepper tapped five
        // times) are not read out as a backlog — Android's live region coalesces them the same way.
        AccessibilityInfo.announceForAccessibilityWithOptions(children, {
            queue: politeness === 'polite' && !supersedesOwn,
        });
    }, [children, politeness, supersedesOwn]);

    const channel = {
        // `role`, not `accessibilityRole`: React Native's Text maps both, but Tamagui's Text (the typed form) maps only
        // `role` in its web build, so an assertive typed region read as plain text there and never as an alert.
        role: politeness === 'assertive' && children !== '' ? ('alert' as const) : undefined,
        accessibilityLiveRegion: politeness,
        'aria-live': politeness,
        // Only iOS: `aria-hidden` there is `accessibilityElementsHidden`, but on Android it would hide the very node
        // whose live region speaks.
        'aria-hidden': visuallyHidden && Platform.OS === 'ios' ? true : undefined,
    };
    // Empty, it stays MOUNTED (Android's region must exist before its text changes) but leaves the layout flow, so a
    // caller mounting it early inside a `gap` layout opens no blank row.
    const offFlow = visuallyHidden || children === '';

    if (typeRole !== undefined) {
        return (
            <LiveRegionText typeRole={typeRole} tone={tone} offFlow={offFlow} {...channel}>
                {children}
            </LiveRegionText>
        );
    }

    return (
        <Text maxFontSizeMultiplier={FONT_SCALE_CAP} {...channel} style={offFlow ? visuallyHiddenStyle : style}>
            {children}
        </Text>
    );
};

/** The region over the message it is given now. */
const Messaged: FC<LiveRegionProps> = ({ occurrence, ...region }) => {
    const slot = useOccurrenceSlot(occurrence);

    if (occurrence === undefined) {
        return <Region {...region} />;
    }

    return (
        <>
            <Region {...region}>{slot === 0 ? region.children : ''}</Region>
            <Region {...region}>{slot === 1 ? region.children : ''}</Region>
        </>
    );
};

/**
 * A region that mounts WITH a message it must say (`announceOnMount`). React 19: the first render answers '' and the real
 * message follows in the next commit, so the message arrives as a change. Its own component, so only the regions that ask
 * for it hold a deferred value: every other region renders its message in the render it is given.
 */
const AnnouncedOnMount: FC<LiveRegionProps> = (props) => {
    const message = useDeferredValue(props.children, '');

    return <Messaged {...props}>{message}</Messaged>;
};

/**
 * Visible text whose appearance and changes are announced to the screen reader.
 *
 * @componentKind render
 */
export const LiveRegion: FC<LiveRegionProps> = (props) =>
    props.announceOnMount === true ? <AnnouncedOnMount {...props} /> : <Messaged {...props} />;
