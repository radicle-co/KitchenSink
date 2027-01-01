# 0118: Boxes with several parts are built from named places

- **Status:** Accepted
- **Date:** 2027-01-01
- **Related:** `docs/CODING_STANDARDS.md` §11.1 (no prop selects a behaviour, no prop carries a component)

## Context

Panels, pages, cards and windows each drew their own layout, and some took their parts through a prop. So a need that many of them shared had to be added once for each layout. Such code is hard to read and hard to change. The component law forbids passing a part through a prop, and one way of composing must serve the whole app.

The first need was a cooking timer. It can end while the cook has a window open, and the window must show it and let the cook silence it. Some windows also did not scroll, so a small screen with large text hid their buttons.

## Decision

### The rule for the whole app

1. One way of composing serves the whole app, web and phone: pages, panels, windows, cards, lists and menus. A box that arranges several parts gives each part a named place. The screen, or the box's own frame, nests the part there. A box with one content takes it as plain `children`.
2. A named place that is filled by nesting a part inside it is allowed, and is the required form. The slot that §11.1 bans is a place filled through a prop, with or without a default. §11.1 alone decides what may be a prop, and every exception.
3. Boxes of one kind form a family, and the app has few families. A record names a family's places before its shared parts are built.
4. A family's places, and points 6 to 10 for windows, bind a new box once the design system exports, for that platform, the frame with those places and the shell the box needs. Until then §11.1 alone applies. New code uses today's shared frame where one exists, and nests its buttons and its search in that frame's `children`. Parts that a feature names and nests itself are correct, and a missing set is not a fault.
5. Older code moves family by family, in its own work. This record asks no pull request to convert older code in a file it changes. A new use of a part passed through a prop is new code, in an old file too. Editing or moving an existing use is not a new use. Windows are the first family. Later records decide the others.

### Windows

6. Every window has the same five places:
    - Head: the title.
    - Toolbar: a search.
    - Body: the content.
    - Actions: the buttons.
    - Foot: what the app puts into every window, such as a ringing timer.

    Window means a dialog, a sheet, a side panel, a photo viewer and a phone menu. The web's own menus are not windows. The app draws nothing in the phone's or the browser's own pickers.

7. In each frame, a screen nests the Body exactly once, and the Toolbar and the Actions at most once each. The shell around the frame supplies what the Head holds: the title, and Close where the window has one. The frame owns the column, how the Body scrolls, the Foot and the place of the snackbar. A Body that is one long list scrolls itself, and the frame adds no second scroller. The shell owns the position, the focus and the closing.
8. Where a window stands is chosen by its shell, never by a prop. A web window of the sheet kind uses one of three shells: at the right side, at the button that opened it, or at the foot of the screen. On a wide screen, a new window uses one of the first two. A narrow screen puts each of these three at the foot. If the button is unknown, or has too little room under it, the shell at the button also puts its window at the foot. Confirm windows and centred dialogs keep their own shells. This decision moves no window of the phone app.
9. The title stays in sight, except while the cook types with the keyboard open and space is short. Then a field's label can take the title's place, and the title and the row with Close can leave until the keyboard closes. The focused field and the control that silences a timer always stay. When the window is too low, one pure rule decides what gives way. The answer changes only classes, styles and states, never the tree, so a focused field is never built again. A photo viewer can keep its title for screen readers only.
10. A test must refuse a new window that is built another way. It keeps a list of the older windows, and that list only shrinks.

## Consequences

- A need that every box of a family shares is added in one place.
- A reader finds the parts of a screen by their names.
- The names of the parts are a contract with every screen, so changing them is expensive.
- A new window nests the parts in a shell. A window that needs only content is the plain sheet, which is a shell with a Body.
- A timer rings outside cooking mode on a platform after every window of that platform can show it, and not before.
- Until the last family has moved, old and new code stand side by side.

## Alternatives

- One frame for every box of the app: a card, a page and a window hold different things, so the frame grows switches that the component law forbids.
- Named places for windows only: every other panel keeps its own layout.
- Passing parts into a box through props: the component law forbids it, and each box keeps its own layout.
- One prop that says where a window stands: a prop that changes the arrangement selects a behaviour, which the same law forbids.
- A temporary sign that floats over the windows until they are moved: it is built for deletion, and it covers what the cook is using.
- A wrapper that looks into its `children` and sorts them into places: the law forbids inspecting `children`.
- A different tree for a short window: the app can build the focused field again, and then the keyboard closes.

## What would change it

A kind of box that no family can hold without a switch.
