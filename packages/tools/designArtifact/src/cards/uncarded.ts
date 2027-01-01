/**
 * @module cards/uncarded — the surface names that deliberately have no component card, each with its reason.
 *
 * Every other discovered component needs a card (`content/designSystem/cards/<Name>/`); `tests/sourceParity` fails on a
 * component with neither a card nor an entry here, and on an entry here that no longer needs one, so this list cannot
 * grow by accident or outlive its reason.
 *
 * @pattern Registry — a typed table of exceptions, so "no card" is a decision with a stated reason.
 */

/** Surface name to why it has no card. */
export const UNCARDED: Readonly<Record<string, string>> = {
    FadingScroller:
        'A scroller that fades its edges while more content lies past them. It draws nothing until its content is taller than its box, so a still preview would show the content alone.',
    GroundView:
        "Native-only view painted in one of the FadingScroller's grounds. A part of ScrollerArea and ScrollerEdge, never placed on its own.",
    ScrollerArea:
        'An area of a FadingScroller with its own ground. It paints one token behind its content and is never placed for its own sake.',
    ScrollerControl:
        'A named box around a control inside a FadingScroller, so that no edge layer covers it. It draws nothing of its own.',
    ScrollerEdge:
        'One edge layer of the FadingScroller: the fade and the cover. A part of FadingScroller, never placed on its own.',
    ScrollerText:
        'Native-only: the design-system Text, which tells a FadingScroller where its lines stand. It looks as Text does.',
    CookingTimerSummary:
        'The body of a timer row: a part placed inside the row frame and never on its own. ' +
        'The RunningTimerRow card draws it in all three states.',
    PausedTimerRow: 'The paused state of the timer row. The RunningTimerRow card draws all three rows.',
    DoneTimerRow: 'The finished state of the timer row. The RunningTimerRow card draws all three rows.',
    FocusRequestProvider:
        "Provides a screen's focus-request store to the controls beneath it. " +
        'It renders only its children and draws nothing of its own, so a preview would be an empty box.',
    TimerRowFrame:
        'Native-only frame of the three timer rows: the body, then the actions, set apart by the circle gap. ' +
        'A part of the rows, never placed on its own; the RunningTimerRow card draws them.',
    HeaderEyebrowBack:
        'The "‹ {parent}" eyebrow Back is a part of the large title header, not a component a screen places: on web it shows only from 840 px and is display: none below, and on native it renders nothing because the pinned bar owns Back. The LargeTitleHeader card covers the header it belongs to.',
    Elevated:
        'Native-only shadow level for a part that fills itself: a view with the elevation table’s own shadow, ' +
        'placed by design-system parts and never on its own. The card of each part that takes a level draws it.',
    PopupInsetsProvider:
        "A page publishes its bottom bar (the tab bar, the editor's action bar) to the snackbar host, so the " +
        'snackbar rises above it. It renders only its children and draws nothing of its own. ' +
        'The SnackbarHost card covers the placement it feeds.',
    SafeAreaProvider:
        "Artifact-only native component (a shim over react-native-safe-area-context) that the canvas boards mount to place a screen inside an iPhone's insets. It draws nothing of its own, so a preview would be an empty box.",
    ScrollEnd:
        "Native-only end of a scroller's content: the blank room the snackbar covers, given only while a message shows. It draws nothing the cook sees, so a preview would be an empty box. The ScrollHost card covers the scroller it ends.",
    SnackbarBarBox:
        'Native-only box of the drawn snackbar, which the host measures. A part of SnackbarHost, never placed on its own; the SnackbarHost card covers it.',
    ScrollFrame:
        'Artifact-only native component: the native ScrollHost with plain children, for canvas markup that cannot pass a render-prop child. It is a board device and not a product component, and the product component it wraps (ScrollHost) has the card.',
    ButtonLabel:
        "The native Button's label (the Text `cardTitle` role coloured by the Button's surface). A part of Button, never placed on its own; the Button card covers it.",
    StepperButton:
        "The native Stepper's step button: the shared icon button inside the stepper's own frame, in a file of its own. A part of Stepper, never placed on its own; the Stepper card covers it.",
    RadioRowContent:
        "The native RadioList row's content group (the circle and the words, top-aligned). A part of RadioList, never placed on its own; the RadioList card covers it.",
    RadioMark:
        "The native RadioList row's circle, centred in a slot one label line tall. A part of RadioList, never placed on its own; the RadioList card covers it.",
    SegmentFace:
        "The native SegmentedControl's segment face: the elevated view that carries a segment's fill and edge, in a file of its own. A part of SegmentedControl, never placed on its own; the SegmentedControl card covers it.",
    ViewSwitchSlot:
        "The native icon view switch's slot: a view that sets the switch's width and puts it at the end of the free space in a result bar. " +
        'A layout part of the result bar, never drawn on its own; the SegmentedControl card draws the icon switch.',
    EqualShare:
        "The native DialogActions' equal-share wrapper (one child grows to an equal share of a row when `shares` is `equal`). A part of DialogActions, never placed on its own; the DialogActions card covers it.",
    DesignSystemProvider:
        'Native-only Tamagui provider the app mounts once. It draws nothing of its own and is not placed by a screen; previews are themed by the `data-theme` attribute.',
    DesignSystemTheme:
        'Native-only Tamagui provider in a given scheme, reached through DesignSystemProvider. It draws nothing of its own, so a preview would be an empty box.',
    DialogActions:
        'The action row of a dialog or sheet, placed inside DialogFrame and the sheets and measuring the box it sits in.',
    DialogBody:
        'Native-only scrolling body of a DialogFrame: a scroller that holds the content and, when the card is too low, the footer. A part of DialogFrame, never placed on its own; the DialogFrame card draws it.',
    DialogCard:
        'Native-only card of a DialogFrame: it holds the heights of the card, the content and the footer for one opening and decides where the footer sits. It draws nothing of its own and is never placed on its own; the DialogFrame card draws it.',
    DialogContent:
        "Native-only content of a DialogFrame: the title first, then the host's children. A part of DialogFrame, never placed on its own; the DialogFrame card draws it.",
    DialogEngine:
        "Native-only engine of the centred dialog's card (Tamagui's Dialog inside the host's window). Screens place DialogFrame, which the DialogFrame card covers.",
    DialogFooter:
        'Native-only footer of a DialogFrame: under the body while the card has room, the last item of the scroller when it does not. A part of DialogFrame, never placed on its own; the DialogFrame card draws it.',
    DialogFooterInBody:
        "Native-only place for a DialogFrame host's footer inside DialogBody: it draws the footer when the card is too low to hold it still. A part of DialogFrame, never placed on its own; the DialogFrame card draws it.",
    DialogFooterPinned:
        "Native-only place for a DialogFrame host's footer after DialogBody: it draws the footer while the card has room to hold it still. A part of DialogFrame, never placed on its own; the DialogFrame card draws it.",
    KeyboardLift:
        "Native-only frame that lifts the Sheet's content above the keyboard. It has no look of its own and is placed only by the Sheet's engine.",
    LiveRegionText:
        'The text of a LiveRegion that names a type role, held out of the layout flow when empty. A part of LiveRegion, which has the card.',
    OverlayHost:
        'Native-only window every sheet and dialog opens in, and the one door their dismissals use. It draws no component of its own: a scrim and the content it is given.',
    OverlayView:
        'Native-only root view of a window overlay that hears the screen-reader escape gesture. It styles nothing, so a preview would be an empty box.',
    Photo: "Native-only photo primitive (Tamagui over expo-image) with no web sibling: the web leaves draw their photos with an img. Its image is the content a caller passes, so a card would only preview a caller's picture.",
    PinnedFooterScrollRegion:
        'Native-only layout frame around the scroll region of a frame that pins a footer. It keeps the region at least one control tall during the layout pass after a keyboard opens (issue #192), and it draws nothing of its own, so a preview would be an empty box. The Sheet card and the sign-in boards cover the frames it sits in.',
    PinnedSearchOverlay:
        'Native-only half of the pinned search: the field drawn once above a list over a spacer the list holds. It needs a host scroll offset to move, so a static preview cannot show it.',
    PinnedSearchSpacer:
        'Native-only slot the list header holds for the pinned field, with its screen-reader stand-in. It draws nothing visible.',
    ScrollChevron:
        "The scroll hint's chevron, a part of HorizontalScroller on native that Tamagui cannot draw yet. The HorizontalScroller card covers it.",
    ScrollFade:
        "The scroll hint's gradient fade, a part of HorizontalScroller on native that Tamagui cannot draw yet. The HorizontalScroller card covers it.",
    SnackbarOutlet:
        "Native-only slot inside a sheet's or dialog's window where the snackbar draws while that window is open. It has no look of its own, since it places the snackbar the SnackbarHost card covers.",
    SheetEngine:
        "Native-only engine of the Sheet (Tamagui's Sheet inside the host's window). Screens place Sheet, which the Sheet card covers.",
    Text: "Native-only text primitive with no web sibling: web sets type with Tailwind's role utilities. A screen names a type role, and the roles are defined in `typography.ts`.",
    WindowScope:
        'The web window frame: it deepens the overlay depth and mounts the snackbar outlet where the snackbar ' +
        'draws while that window is open. It adds no element and has no look of its own. The web twin of ' +
        'OverlayHost; the SnackbarHost card covers the placement it feeds.',
    WindowAnnouncementSlot:
        'The text a window speaks for the page below it: a visually hidden polite region in each open window. It ' +
        'draws nothing the cook sees and has no look of its own. The SnackbarHost card covers the windows it lives in.',
    ToneScope:
        "Native-only scope that states a surface's tone to Tamagui's theme and to the JS tone context. It draws nothing of its own; Surface and every self-painting root state their tone through it.",
};
