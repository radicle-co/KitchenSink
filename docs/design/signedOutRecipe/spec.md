# Signed-out recipe page: SPECIFY (web and mobile)

**What this is.** The build spec for the page that a person without an account sees when they open a shared recipe, and
for what they see right after they sign in from it. It covers feature 003A (`specs/003A-signed-out-reading/`), stories
US1 to US6. The boards are on the two recipe detail canvases, `docs/design/canvases/recipeDetailWeb` and
`docs/design/canvases/recipeDetailMobile`, and every board name starts with `RecipeSignedOut`.

**Rests on.** 003A FR-008, FR-012 and FR-018 to FR-027. 021 FR-011, FR-014, FR-017, FR-019, FR-024, FR-036 and FR-050 to
FR-052. The owner's screen decisions in `docs/design/uiRefreshWorkshop5/ownerFeedback.md`. `docs/design/modalUsage.md`.

**Standing.** Every judgement here about what a person prefers is expert opinion, not tested with users. The owner
chose the look and the logo on 2026-12-26, the web header as one floating piece of glass with a smaller logo on
2026-12-28, and the app's view and the messages on glass, in the app and on the web, on 2026-12-31. This is a design document. No component or key that it calls "new" exists yet.

## 1. Purpose

A friend taps a shared link, has no account, and wants to read the recipe and cook from it. The page gives them the
recipe first. It asks for an account second, and only twice: in the quiet header and in the card at the end.

## 2. Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Why                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| S1  | No app shell: no sidebar and no tab bar. The web page has one header row. So has the app: the logo and the name, which are not a control, and no close control.                                                                                                                                                                                                                                                                                                        | The destinations need an account (US2 scenario 1).                                                                |
| S2  | The header has "Sign in" and "Create account". Both are quiet. The page's only filled button is "Create account" in the end card.                                                                                                                                                                                                                                                                                                                                      | 021-FR-050 allows two prompts. At the top, the recipe is the loudest thing.                                       |
| S3  | The words are "Create account", not "Sign up".                                                                                                                                                                                                                                                                                                                                                                                                                         | The phone app's button says "Create account".                                                                     |
| S4  | The actions are "Save", "Save a copy" and "Rate" (accessible name "Rate this recipe"). A recipe written by Commise also has "Report a problem". There is no Start cooking, Add to plan or Follow.                                                                                                                                                                                                                                                                      | FR-020. The short "Rate" keeps all three on one row at 390 px.                                                    |
| S5  | Signed out, rating is a button and not tappable stars. The total and the count show above the title when there is a rating.                                                                                                                                                                                                                                                                                                                                            | The way back from sign-in carries only "rate", so a tapped star would lose its value.                             |
| S6  | The photo sits in a box with a fixed size that crops. On a phone it is 432 px high at full width and runs under the header. From 640 px it sits beside the title and runs to the right edge of the window.                                                                                                                                                                                                                                                             | The answer gives no size, so a fixed box stops the text from jumping. The photo leads the page.                   |
| S7  | The cook's name shows only when the answer has an author. An erased cook shows "Former member" in its place, with no link. With no author, there is no line and no gap.                                                                                                                                                                                                                                                                                                | US3 scenario 5. The answer omits the author until creator profiles ship (012).                                    |
| S8  | On a recipe written by Commise, the credit always uses `credit.writtenNoCook`. Section 6 names the other credits.                                                                                                                                                                                                                                                                                                                                                      | A signed-out reader never gets the name of the cook who checked the steps.                                        |
| S9  | Not available, unavailable, paused and offline share one layout: a heading, at most one line, and "Try again" where trying again can help. They stand on one panel of glass in the middle of the screen. Behind it is a quiet drawing of the sea, with one weather for each message.                                                                                                                                                                                   | They differ in words, not in shape. The drawing carries no meaning of its own and is hidden from a screen reader. |
| S10 | On web from 640 px, the sheet is a popover that opens under the pressed button. Below 640 px and on every native size it is a bottom sheet. It is never a centred dialog.                                                                                                                                                                                                                                                                                              | `modalUsage.md` section 4.                                                                                        |
| S11 | After sign-in, the person lands on the app's own recipe screen. One card under the title offers the action once. Nothing opens or happens by itself, except that "Report a problem" opens its form.                                                                                                                                                                                                                                                                    | FR-020 and 021-FR-052. The report form is its own confirmation.                                                   |
| S12 | On the public page, a tap by a signed-in person on any action opens the recipe in the app with that action offered. This is the same path as after sign-up. The sheet does not open when the browser holds a session. If the session has expired, the app address sends the person to sign-in and keeps the way back. This holds only when `then` is one of its four known values. With none, or an unknown one, an open recipe goes to the public page (003A FR-027). | It works from the first moment and needs no saving or rating code on the public page.                             |

## 3. Look

- **Ground.** The page colour goes from storm mist at the top to warm sand at the end. White surfaces carry what a person
  uses: nutrition, the plan, the ingredients and the end card. The steps hang on one line.
- **Phone.** The photo runs to the top edge. On web the header floats over it. In the app the header lies on it. A white
  sheet with round corners rises over the photo.
- **From 640 px.** The title stands on the mist ground beside the photo. The header reaches across both halves.
- **No photo.** The mist ground, with no placeholder. On desktop a very faint sea stands at the right.
- **Scrolled.** On web the header stays the same piece of glass, and the page's own colour fades in behind it. In the app the
  header, with its logo and name, takes a quiet mist ground, and "Create account" becomes plain text like "Sign in". Its place and its touch area
  do not change. Below 1000 px the ingredients bar stands under the header, on web with a gap of 8 px.
  From 1000 px there is no bar: the ingredients stand beside the steps. On web they stay in view, as on the current recipe
  page. In the app (an iPad on its side) they scroll with the page, as they do today.
- **Buttons.** Save, Save a copy, Rate, and both buttons of the sheet use a soft tinted fill. "Try again" and "Go to Home"
  have an icon. On the glass panel they have a soft fill.
- **Bold in the steps.** Only an amount ("3 tbsp") is bold. Times and temperatures are not.
- **Dark theme.** Its own ground, cards one step lighter, and a thin light-blue edge on what floats.

### The web header

One floating piece of glass holds the logo, the name, "Sign in" and "Create account". Both ends are half circles. The
page shows through it, softly blurred. The Data sources page has the same header. The app does not.

| Size                          | 320 to 359 px | 360 to 639 px | From 640 px | From 1000 px                     |
| ----------------------------- | ------------- | ------------- | ----------- | -------------------------------- |
| Height                        | 52            | 52            | 56          | 56                               |
| From the top                  | 8             | 8             | 12          | 12                               |
| From each side                | 8             | 12            | 20          | 20 or more, at most 1160 px wide |
| Each link, height             | 44            | 44            | 48          | 48                               |
| Ingredients bar, from the top | 68            | 68            | 76          | none                             |

The widths are for the default text size. The steps are 22.5rem, 40rem and 62.5rem.

| Colour                                     | Light                                                                             | Dark                                                                        |
| ------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Fill                                       | `rgb(250 253 255 / .54)`                                                          | `rgb(18 32 46 / .4)`                                                        |
| Filter, as one value                       | `blur(8px) saturate(1.7) contrast(.5) brightness(1.34)`                           | `blur(8px) saturate(2) contrast(.7) brightness(.62)`                        |
| Light on the edge, 1.25 px, at 100 degrees | `rgb(255 255 255 / .95)`, in the middle, 30% to 66%, `.28`                        | `rgb(214 232 248 / .5)`, in the middle, 30% to 66%, `.1`                    |
| Line outside, 0.5 px                       | `rgb(30 60 90 / .2)`                                                              | `rgb(0 0 0 / .35)`                                                          |
| Shade inside                               | `inset 0 0 9px rgb(50 92 127 / .16), inset 0 2px 3px -1px rgb(255 255 255 / .95)` | `inset 0 0 9px rgb(0 0 0 / .3), inset 0 2px 3px -1px rgb(214 232 248 / .5)` |
| Shadow                                     | `0 1px 3px rgb(20 40 60 / .1), 0 10px 28px -8px rgb(20 40 60 / .34)`              | `0 1px 3px rgb(0 0 0 / .3), 0 12px 30px -8px rgb(0 0 0 / .6)`               |
| Fade behind                                | `rgb(239 243 246)`                                                                | `rgb(20 30 40)`, on Data sources `rgb(30 52 71)`                            |

- **Solid look.** A browser that cannot draw the whole filter, a person who asks for less transparency where the browser
  tells the page, and a person who asks for more contrast get `paperRaised` with no filter, no light on the edge and no
  shade inside, in the same place and size. More contrast also gets a line of 1 px in `ink` and no shadow. A contrast
  theme of the system gets `Canvas` with a line of 1 px in `CanvasText`, drawn inside the box. There the words and the
  logo are `LinkText`, the focus line is `Highlight`, and the fade is `Canvas`.
- **Fade behind.** It shows once the page has moved, and only while the header stays at the top. It is 88 px high: `.6` at
  the top, `.34` at 45%, 0 at the end. With the ingredients bar it is 116 px high on a phone: `.5` at the top, `.34` at
  44 px, opaque from 59 to 72 px, 0 at the end. From 640 px it is 124 px high: `.5` at the top, `.34` at 52 px, opaque
  from 67 to 80 px, 0 at the end. So no text shows in the gap. The bar is solid. The fade takes no touches.
- **Not in one row.** When the four parts do not fit in one row, for any reason, the logo stands above the links, with
  round corners of 22 px, and the header leaves with the page. It also leaves with the page in a window lower than 320 px.
- **Focus and press.** The focus line is 2 px in `focus-ring`, inside the glass and around the link. A pressed link has
  `ink` at 8% behind its word, and never behind the logo.

### The logo

The logo file `packages/apps/commise/web/public/images/logo.png` keeps its shape. No shortened or redrawn version is allowed. Only its colour changes. The app
icon, the start screen and the browser icon do not change.

| Where                          | Height |
| ------------------------------ | ------ |
| Web at 320 px, and every phone | 30 px  |
| Web from 640 px, and iPad      | 34 px  |
| Beside text at 200%            | 44 px  |

| Theme | Colour, on the web over a photo too |
| ----- | ----------------------------------- |
| Light | `#325C7F`                           |
| Dark  | `#96BCDE`                           |

In the app the logo is white while the header lies on a photo, like the words beside it. The name stands 8 px after the
logo in 16/24, on an iPad 9 px after it in 18/28. At 200% it is 12 px after it in 32/48, and "Sign in" and "Create
account" go to a row of their own.

### The message panel in the app

One panel of glass in the middle of the screen holds the text and the button. The sea fills the whole screen behind it,
and the sun or a wave crosses the panel's edge. The panel is not a dialog: nothing lies behind it, and nothing closes it.

| Size                             | Phone                              | iPad                                              | Phone, text from 150%              |
| -------------------------------- | ---------------------------------- | ------------------------------------------------- | ---------------------------------- |
| Width                            | the window less 20 px on each side | 480 at most, and at least 20 px free on each side | the window less 20 px on each side |
| Corner                           | 40                                 | 40                                                | 40                                 |
| Space inside: top, sides, bottom | 32, 24, 28                         | 36, 40, 32                                        | 28, 20, 28                         |

The panel stands in the middle of the screen while it fits between the header and the bottom edge. If it does not fit, at
any text size and on a phone on its side too, it starts 20 px under the header and the page scrolls. With the app's own
bar at the bottom (back from sign-in), the bar counts as the bottom edge, and the panel stands in the middle of the room
above it.

The text is centred. The button stands 20 px under it, at least 48 px high, with round ends. Except for its fill it is the house's
soft button: pressed, focus line and busy look. While "Try again" works, it keeps its words, its width and the focus.

| Where                                            | The panel                               |
| ------------------------------------------------ | --------------------------------------- |
| iPhone and iPad with the system's glass (iOS 26) | The system's glass                      |
| Android, and iOS without it                      | Our own colour and edge, below. No blur |
| "Reduce transparency" is on                      | Solid `paperRaised`, on every device    |

| Our own panel                             | Light                                                                  | Dark                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| Fill                                      | `rgb(250 253 255 / .62)`                                               | `rgb(18 32 46 / .6)`                                            |
| Light on the edge, 1.5 px, at 118 degrees | `rgb(255 255 255 / .98)`, in the middle, 32% to 66%, `.3`              | `rgb(214 232 248 / .55)`, in the middle, 32% to 66%, `.12`      |
| Line outside, 0.5 px                      | `rgb(30 60 90 / .16)`                                                  | `rgb(0 0 0 / .35)`                                              |
| Shadow                                    | `0 2px 6px rgb(20 40 60 / .08), 0 28px 56px -20px rgb(20 40 60 / .42)` | `0 2px 6px rgb(0 0 0 / .25), 0 28px 56px -20px rgb(0 0 0 / .7)` |
| Fill of the button                        | `rgb(255 255 255 / .62)`                                               | `rgb(150 188 222 / .18)`                                        |

The boards also draw a soft light inside the panel. It only shows what the system's glass does, and nobody builds it.

If words on the system's glass miss the contrast in section 8 on a real device, iPhones get our own panel too.

### The message panel on the web

The same panel, with live blur. It is a second piece of glass beside the header, which does not change. The two never touch.

| Size                             | Below 640 px                                                | From 640 px | Text at 200%, below 640 px         | Text at 200%, from 640 px                         |
| -------------------------------- | ----------------------------------------------------------- | ----------- | ---------------------------------- | ------------------------------------------------- |
| Width                            | the window less 12 px on each side, in line with the header | 480         | the window less 12 px on each side | at most 960, and at least 20 px free on each side |
| Corner                           | 40                                                          | 40          | 40                                 | 40                                                |
| Space inside: top, sides, bottom | 32, 24, 28                                                  | 36, 40, 32  | 28, 20, 28                         | 36, 40, 32                                        |

The panel stands in the middle of the page, both ways. If it does not fit under the header, it starts 20 px under the
header and the page scrolls. At 200% below 640 px it starts 40 px under the two-row header. It never lies under the header.
After signing in, inside the app's own navigation, the panel stands in the middle of the room that the menu or the bar leaves.

The text is centred: the heading in 28/36, 8 px under it the line in 16/24, and 20 px under that the button. The button is at
least 48 px high, with round ends, `0 24px 0 20px` inside and an icon of 20 px in `action-text`.

| Panel                | Light                                       | Dark                                      |
| -------------------- | ------------------------------------------- | ----------------------------------------- |
| Fill                 | `rgb(250 253 255 / .24)`                    | `rgb(18 32 46 / .26)`                     |
| Filter, as one value | `blur(3px) saturate(1.12) brightness(1.03)` | `blur(3px) saturate(1.12) brightness(.9)` |
| Shade inside         | `inset 0 0 22px rgb(50 92 127 / .14)`       | `inset 0 0 22px rgb(0 0 0 / .25)`         |

The light on the edge, the line outside, the shadow and the fill of the button are those of our own panel in the app. The solid
look has the rules of the web header.

**Signed in.** When the session of the visitor can read the recipe, the message "not available" gets one line and "Open
recipe". Both come after the first paint: the heading keeps its place and the panel grows downwards. Until the answer is
there, and when the call fails, nothing shows. Nothing takes the focus, and the line is announced once, politely.

## 4. Layout by width

| Width                                                       | Layout                                                                                                                                             |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone (web below 640, iPhone 390, Android 384)              | One column: header, photo, rating, title, credit, facts, actions, description, nutrition, before you start, ingredients, steps, licence, end card. |
| Tablet portrait (web 768, iPad 820)                         | Photo beside the title, then one column on the same left edge.                                                                                     |
| Tablet landscape and desktop (web 1024 and 1280, iPad 1194) | Two columns under the title: ingredients beside the steps. The end card spans both.                                                                |

The licence stands between the steps and the end card. The boards do not draw it: its words and its look come with 016.
When the recipe has them, its cuisine, tags, ingredient groups, step timers and further photos show as on the current
recipe page: the cuisine above the title, the tags under the description, a group's name above its ingredients, a timer
with its step, and the further photos in the same photo box, one at a time. The boards draw the cuisine only.

"Before you start" follows the recipe page of a signed-in person: it shows here when it shows there. That section is
designed and not built, and this design adds nothing to it.

At 320 px and 200% text, the two header controls stand one above the other, on web under the logo, and the actions stack.
No label is cut, and the page never scrolls sideways.

## 5. Web and native

| Element                       | Web                                                                    | Native                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Way out                       | Browser back. The logo and name go to the front door, which is sign-in | No control of its own. iOS draws the way back to the app that the link came from. Android Back leaves the app at once |
| Loading                       | None: the page arrives whole                                           | A skeleton with a loading label                                                                                       |
| Offline                       | The browser's own page                                                 | The offline message                                                                                                   |
| Too many requests             | The host's own response. We draw no page for it                        | The paused message, with the time                                                                                     |
| "Open in the app"             | A text link under the actions, below 640 px                            | None                                                                                                                  |
| Signed-in extras              | They appear after the page loads                                       | None: a signed-in person gets the app's recipe screen                                                                 |
| The sheet                     | A popover from 640 px, else a bottom sheet                             | A bottom sheet on every size, iPad included                                                                           |
| The ingredients, from 1000 px | They stay in view beside the steps                                     | They scroll with the page (an iPad on its side)                                                                       |

## 6. States

A size that a row does not draw follows the nearest drawn one: 320 and 384 follow 390, 1024 and 1194 follow 1280, and 768
and 820 follow each other. The scrolled page from 1000 px has no board: section 3 names what differs. Between native and web, section 5 names what differs. The Save a copy, Rate and Report sheets have
the form of the Save sheet at each size. Every board draws in the light and in the dark theme.
Board names with `Dark` always show the dark theme.

| State                                            | What shows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Boards                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Full recipe                                      | Section 4. A signed-out reader can tick ingredients. The ticks are lost on reload (FR-024), and no text says so                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `RecipeSignedOut`, `RecipeSignedOutScrolled`                                                                     |
| No photo                                         | The title takes the full width                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `RecipeSignedOutNoPhoto`                                                                                         |
| Written by Commise                               | The same page with "Written by Commise", its "About this recipe" details, and "Report a problem" once the report form exists (016)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `RecipeSignedOutCommiseWritten`, `RecipeSignedOutAboutOpen`                                                      |
| Adapted, family, copied or public domain recipe  | The credit uses the words and the place that the recipe page of a signed-in person has, once 016 supplies them. No new design here                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | None                                                                                                             |
| Erased cook, no rating, nutrition partly missing | "Former member". No rating line. When food data is missing, each ingredient line still shows in the cook’s own words. A line inside Nutrition says what is missing, and never a banner. The closed row still gives the calories that are known, as in the app. The heading row opens and closes the section, with an arrow at its end. Open, the four numbers stand in four equal columns, with the word under its number. A column is at least 4 rem wide, so large text gives fewer columns and more rows. The section ends with the source line and the "Data sources" link (`docs/design/ingredientSpecialization.md` §S15), when the public answer says `hasCatalogNutrition: true`. An answer without that field counts as true. On the web the link opens `/{locale}/legal/sources`, which needs no account. In the app it opens the Data sources sheet over the recipe. Missing for all: one sentence, no numbers, no arrow. A recipe with no ingredients has no Nutrition section | `RecipeSignedOutStates`                                                                                          |
| Loading (native)                                 | A skeleton of the recipe under the header. No panel. "Sign in" and "Create account" work already                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `RecipeSignedOutLoading`                                                                                         |
| Not available                                    | One layout for private, deleted, hidden, retired, malformed and unknown: every `404` and `410`. The header stays. No button and no end card                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `RecipeSignedOutNotAvailable`                                                                                    |
| Not available, signed in (web)                   | The same page for a visitor whose session can read the recipe, the owner included: one more line and "Open recipe". It never says "your recipe"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `RecipeSignedOutNotAvailableSignedIn`                                                                            |
| Unavailable                                      | Any other failed call: a timeout, a network error or a `5xx`, and on web also a `429` to our web server. The page never says which recipe it is, so a stranger learns nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `RecipeSignedOutUnavailable`                                                                                     |
| Offline (native)                                 | Only when the phone itself reports no connection. It does not try again by itself. If the phone goes offline while the recipe shows, the recipe stays                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `RecipeSignedOutOffline`                                                                                         |
| Paused (native)                                  | Any 429. `Retry-After` seconds become minutes, rounded up, at least 1. The number does not count down. "Try again" asks at once and shows the new time                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `RecipeSignedOutPaused`                                                                                          |
| The owner's own recipe (web)                     | After the page loads, a strip at the bottom edge. It moves nothing, the page has room for it at its end, and it never covers the control that has focus. Close hides it until the next load. The owner sees "Save" only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `RecipeSignedOutOwnerNote`                                                                                       |
| Signed-in visitor (web)                          | The header shows their avatar in place of the two controls and keeps its height. The end card goes. The actions follow S12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `RecipeSignedOutSignedIn`                                                                                        |
| The sheet                                        | The dish as a small picture, the title, one line, and two equal buttons                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `RecipeSignedOutSheetSave`, `RecipeSignedOutSheetCopy`, `RecipeSignedOutSheetRate`, `RecipeSignedOutSheetReport` |
| Back from sign-in                                | These boards specify only the card and its place, in the app’s own recipe screen. Everything else there, its actions included, follows the current recipe detail boards for a signed-in person, and not these pictures. One card under the title. The address loses the action when the card shows, and also when no card shows, so a reload never shows it again. "Not now" or the action removes it. No card when the action does not fit: the owner for Rate and Save a copy, or a recipe that is already rated. The app cannot tell that a recipe is already saved, so the Save card shows then too. If the person closes the collection picker with no choice, the card does not come back                                                                                                                                                                                                                                                                                            | `RecipeSignedOutReturnSave`, `RecipeSignedOutReturnCopy`, `RecipeSignedOutReturnRate`                            |
| Back from sign-in, recipe gone                   | The message layout inside the app's own navigation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `RecipeSignedOutReturnGone`                                                                                      |
| Text at 200%                                     | Everything wraps and nothing is cut. In the sheet the text scrolls and both buttons stay in view                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Each name with `LargeText`                                                                                       |

"Try again" on web is a plain page load. A failed page can stay for up to 5 minutes, so the words say that it can take a few
minutes.

## 7. Words and keys

`RecipeSignedOutWords` draws the same table on each canvas. "New" means that the build adds the key. "None yet" is the section
"Before you start": the work that builds it on the recipe page names its keys. "Public version copy"
means that the design in `docs/design/publicVersion/` owns the words, and the feature that ships first adds the key.

### Header

| Where       | Platform | Words            | Key                          | Key today |
| ----------- | -------- | ---------------- | ---------------------------- | --------- |
| Every state | web      | "Sign in"        | `publicPage.signIn`          | new       |
| Every state | native   | "Sign in"        | `publicRecipe.signIn`        | new       |
| Every state | web      | "Create account" | `publicPage.createAccount`   | new       |
| Every state | native   | "Create account" | `publicRecipe.createAccount` | new       |

### Recipe page

| Where                                                                 | Platform | Words                                                                                                                                                     | Key                                                    | Key today               |
| --------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------- |
| Rating                                                                | both     | "{count} ratings"                                                                                                                                         | `rating.ratingCountOther`                              | rating/messages.ts      |
| Rating, 1                                                             | both     | "{count} rating"                                                                                                                                          | `rating.ratingCountOne`                                | rating/messages.ts      |
| Facts                                                                 | both     | "Total"                                                                                                                                                   | `detail.totalLabel`                                    | recipes/messages.ts     |
| Facts                                                                 | both     | "Prep"                                                                                                                                                    | `detail.prepLabel`                                     | recipes/messages.ts     |
| Facts                                                                 | both     | "Difficulty"                                                                                                                                              | `detail.difficultyLabel`                               | recipes/messages.ts     |
| Facts, the value                                                      | both     | "Easy, Medium, Hard"                                                                                                                                      | `difficultyEasy`, `difficultyMedium`, `difficultyHard` | recipes/messages.ts     |
| Actions                                                               | both     | "Save"                                                                                                                                                    | `publicRecipe.action.save`                             | new                     |
| Actions                                                               | both     | "Save a copy"                                                                                                                                             | `detailActions.saveCopy`                               | actions/messages.ts     |
| Actions. Its accessible name is “Rate this recipe”                    | both     | "Rate"                                                                                                                                                    | `publicRecipe.action.rate`                             | new                     |
| Written by Commise only, once the report form exists                  | both     | "Report a problem"                                                                                                                                        | `REPORT_ACTION`                                        | recipeState/messages.ts |
| Below 640 px                                                          | web      | "Open in the app"                                                                                                                                         | `publicRecipe.openInApp`                               | new                     |
| The cook erased their account                                         | both     | "Former member"                                                                                                                                           | `formerMemberStandalone`                               | byline/messages.ts      |
| Heading                                                               | both     | "Nutrition"                                                                                                                                               | `detail.nutritionTitle`                                | recipes/messages.ts     |
| Nutrition closed, all known or some missing                           | both     | "{calories} cal per serving"                                                                                                                              | `detail.nutritionSummary`                              | recipes/messages.ts     |
| Nutrition open, after each number                                     | both     | "cal, protein, carbs, fat"                                                                                                                                | `publicRecipe.nutrition.values`                        | new                     |
| Nutrition open, 1 missing                                             | both     | "Nutrition is missing for 1 ingredient."                                                                                                                  | `publicRecipe.nutrition.missing` (one)                 | new                     |
| Nutrition open, 2 or more missing                                     | both     | "Nutrition is missing for {count} ingredients."                                                                                                           | `publicRecipe.nutrition.missing` (other)               | new                     |
| Nutrition open, last line, where a number comes from the food catalog | both     | "Nutrition comes from public food databases."                                                                                                             | `detail.nutritionSourceNote`                           | recipes/messages.ts     |
| The link after it                                                     | both     | "Data sources"                                                                                                                                            | `detail.nutritionSourcesLink`                          | recipes/messages.ts     |
| Nutrition missing for all                                             | both     | "Nutrition isn’t available."                                                                                                                              | `publicRecipe.nutrition.none`                          | new                     |
| Before you start, the whole section                                   | both     | "Before you start, Hide, Do first, {time} hands-on, {time} in the oven, {time} rest, About {time} from start to the table. The rest is not in the total." | none yet                                               | the recipe page boards  |
| Heading                                                               | both     | "Ingredients"                                                                                                                                             | `detail.ingredientsHeading`                            | recipes/messages.ts     |
| After the heading                                                     | both     | "for {count}"                                                                                                                                             | `detail.ingredientsFor`                                | recipes/messages.ts     |
| Ingredients bar, scrolled                                             | both     | "{count} items"                                                                                                                                           | `detail.pinnedItemsOther`                              | recipes/messages.ts     |
| Heading                                                               | both     | "Steps"                                                                                                                                                   | `detail.instructionsHeading`                           | recipes/messages.ts     |
| End card, title                                                       | both     | "Keep this recipe"                                                                                                                                        | `publicRecipe.endCard.title`                           | new                     |
| End card, and the sheet for Save, Save a copy and Rate                | both     | "With a free account you can save recipes to collections, make your own copy to change, and rate recipes."                                                | `publicRecipe.endCard.body`                            | new                     |

### Written by Commise

| Where                                                      | Platform | Words                                                                                           | Key                        | Key today               |
| ---------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- | -------------------------- | ----------------------- |
| Under the title                                            | both     | "Written by Commise"                                                                            | `ORIGIN_COMMISE_WRITTEN`   | recipeState/messages.ts |
| Title of the details, and name of the question mark button | both     | "About this recipe"                                                                             | `publicRecipe.about.title` | new                     |
| Name of the button that closes the details                 | both     | "Close about this recipe"                                                                       | `publicRecipe.about.close` | new                     |
| First line of the details                                  | both     | "Steps written by Commise with AI, read and shared by a cook."                                  | `credit.writtenNoCook`     | public version copy     |
| Free site only                                             | both     | "Based on a recipe at {site}. Not affiliated."                                                  | `credit.basedOn`           | public version copy     |
| Last line of the details                                   | both     | "It’s shared under {licenceName}, credited to Commise and contributors, and so are your edits." | `review.licence`           | public version copy     |

### Sheet

| Where                             | Platform | Words                                                                           | Key                              | Key today               |
| --------------------------------- | -------- | ------------------------------------------------------------------------------- | -------------------------------- | ----------------------- |
| Name of the button that closes it | both     | "Close"                                                                         | `publicRecipe.close`             | new                     |
| After Save                        | both     | "Save this recipe"                                                              | `publicRecipe.sheet.saveTitle`   | new                     |
| After Save a copy                 | both     | "Save a copy"                                                                   | `publicRecipe.sheet.copyTitle`   | new                     |
| After Rate                        | both     | "Rate this recipe"                                                              | `publicRecipe.sheet.rateTitle`   | new                     |
| After Report a problem            | both     | "Report a problem"                                                              | `publicRecipe.sheet.reportTitle` | new                     |
| After Report a problem, the line  | both     | "A report hides this recipe until we check it, so we need to know who sent it." | `REPORT_SIGN_IN.body`            | recipeState/messages.ts |

### Messages

| Where                                        | Platform | Words                                                                                   | Key                                     | Key today                 |
| -------------------------------------------- | -------- | --------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------- |
| Loading, for a screen reader                 | native   | "Loading recipe…"                                                                       | `loadingLabel`                          | detail/messages.ts        |
| Not available                                | both     | "This recipe isn’t available."                                                          | `recipeUnavailable`                     | core/common/messages.ts   |
| Not available, signed in, line               | web      | "You can open it with your account."                                                    | `publicRecipe.notPublic.signedIn`       | new                       |
| Not available, signed in, button             | web      | "Open recipe"                                                                           | `open`                                  | collections/messages.ts   |
| Could not load, heading                      | both     | "We couldn’t load this recipe."                                                         | `errorTitle`                            | detail/messages.ts        |
| Could not load, line                         | both     | "The problem is on our side. It can take a few minutes to clear."                       | `publicRecipe.unavailable.body`         | new                       |
| Offline, heading                             | native   | "You’re offline"                                                                        | `offlineTitle`                          | core/offline/messages.ts  |
| Offline, line                                | native   | "Connect to the internet to read this recipe."                                          | `publicRecipe.offline.body`             | new                       |
| Paused, heading                              | native   | "This page is paused for a moment."                                                     | `publicRecipe.rateLimited.title`        | new                       |
| Paused, 1 minute                             | native   | "Many pages were opened from your network. You can open it again in 1 minute."          | `publicRecipe.rateLimited.body` (one)   | new                       |
| Paused, 2 or more minutes                    | native   | "Many pages were opened from your network. You can open it again in {minutes} minutes." | `publicRecipe.rateLimited.body` (other) | new                       |
| Paused, time not known                       | native   | "Many pages were opened from your network. You can open it again in a few minutes."     | `publicRecipe.rateLimited.bodyNoTime`   | new                       |
| Could not load; offline and paused on native | both     | "Try again"                                                                             | `retry`                                 | core/boundary/messages.ts |

### Owner’s note

| Where                             | Platform | Words                                 | Key                           | Key today |
| --------------------------------- | -------- | ------------------------------------- | ----------------------------- | --------- |
| The strip at the bottom           | web      | "This is how others see your recipe." | `publicRecipe.ownerNote.text` | new       |
| Its link                          | web      | "Edit recipe"                         | `publicRecipe.ownerNote.edit` | new       |
| Name of the button that closes it | web      | "Hide this note"                      | `publicRecipe.ownerNote.hide` | new       |

### Back from sign-in

| Where                               | Platform | Words                         | Key                          | Key today |
| ----------------------------------- | -------- | ----------------------------- | ---------------------------- | --------- |
| Save offered                        | both     | "Save this recipe?"           | `publicRecipe.offer.save`    | new       |
| Save a copy offered                 | both     | "Save a copy of this recipe?" | `publicRecipe.offer.copy`    | new       |
| Rate offered                        | both     | "Rate this recipe?"           | `publicRecipe.offer.rate`    | new       |
| Every offer                         | both     | "Not now"                     | `publicRecipe.offer.notNow`  | new       |
| The recipe is not available, line   | both     | "You’re signed in."           | `publicRecipe.gone.signedIn` | new       |
| The recipe is not available, button | both     | "Go to Home"                  | `publicRecipe.gone.home`     | new       |

No nutrition numbers are missing: no line about missing numbers. All are missing, also when the only ingredient is the missing one:
"Nutrition isn’t available." wins.

## 8. Accessibility

- The recipe title or the message heading is the page's one H1. On native, focus goes to it when the view opens.
- The owner's strip and the signed-in changes load late. They never move focus, and no text above the end card moves after
  the first paint.
- The sheet has its title as its name. In the bottom sheet, focus goes to the title. In the popover, focus goes to the first
  control. Escape and Close shut it, and focus returns to the pressed button.
- The card after sign-in is announced once, politely.
- Native: "Try again" keeps focus while it works, and a repeated failure is announced. Web: focus starts at the top, as on
  any page load.
- Each target is at least 44 pt on iOS and on web, and at least 48 dp on Android.
- Text grows to 200% on web and to the largest system size on native.
- On web, the colour behind the header fades in and out over 200 ms when the page scrolls, and the header itself does not
  change. In the app, the header changes with a short fade. Both are instant for a person who asks for less motion. There
  is no other motion.
- Web header, over any photo and any page: words 4.5:1 or better, logo and focus line 3:1 or better, also while a link is
  pressed. The blur does not count toward this. The other three parts of the filter do. While the header stays at the top,
  a control that takes focus is never hidden under it.
- App header, words on the photo: 4.5:1 or better on any photo, a plain white one included. The dark shade over the photo
  starts at the top edge of the screen, status bar included. It is 62% or more down to the end of the header words, and then
  fades. At 200% it grows with the header.
- The message panel: text 4.5:1 or better, title and icon 3:1 or better, over the sea of its own screen. The
  message is announced once.
- Contrast: button labels 6.7:1 or better, grey text 4.57:1 or better, icons 3.9:1 or better, in both themes. The middle
  part of the bar in "Before you start" is lighter, and the words under it carry the meaning.

## 9. The link preview

The picture and the words that a chat shows for a shared link (021 FR-033 and FR-034, US7). The chat draws the card. We give it one
picture of 1200 by 630 px, a title and a description. The owner chose this look on 2026-12-31. Boards:
`RecipeSignedOutLinkPreview*` on the web canvas. It always has the light look, because a chat does not tell its theme.

| Case          | Picture                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| With a photo  | Title and logo on the mist ground at the left. The photo at the right, 660 px wide, one round corner of 72 px |
| No photo      | The title on the sky of the sea drawing. The logo on a white pill at the bottom left                          |
| Not available | The same sea with the logo and the name only. One picture for every such address, and nothing of the recipe   |

- **Title in the picture.** Manrope 600, `#171B20`. Up to 34 characters 64/72 px, up to 64 characters 52/60 px, longer 44/52 px. If the longest word is wider than the text at that size, the title takes the next smaller size. If it is too wide at 44 px too, the word breaks. Beside a photo the text is 440 px wide, without a photo 760 px. At most
  5 lines, at the smallest size 7, then an ellipsis. The full title is in the page's title tag.
- **Logo.** 92 px high, its shape unchanged, `#325C7F`, with the name at 48 px. On the "not available" card 136 px and 80 px.
- **A script that the font lacks.** The card is drawn without the title, never with empty boxes.

| Words                         | Recipe                                                                                                                                                                                            | Not available  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Title                         | The recipe's title                                                                                                                                                                                | "Commise"      |
| Description                   | The recipe's own description, shortened at a word. Without one, total time and servings as the page writes them: "1 h 50 min · 4 servings", or the part that exists. With neither, `home.tagline` | `home.tagline` |
| Alternative text of the image | The recipe's title                                                                                                                                                                                | "Commise"      |

A version written by Commise uses its own description and the cook's own photo, never the source's. No new key.

A chat that cuts the picture to a square loses the start of the title. The dish and the title under the picture stay. Not
checked: real chat apps.

## 10. Design system changes

- `Popover` on web opens from an existing button, given as a child, and uses `Sheet` below 640 px.
- A soft tinted button.
- The page ground from mist to sand, with a light and a dark value.
- Web: a public header as one floating piece of glass, with a solid look. It is the same over a photo and over the page.
- App: a public header with three looks: on a photo, on the ground, and scrolled.
- App: a glass panel for a message, with the system's glass, our own look without blur, and a solid look.

## 11. Not in this design

- Comments, creator pages, store prompts, the licence panel and the report form.
- For a signed-in person who can read a recipe that is not public: the link to it in the app (021 FR-013).
- For the owner of a version written by Commise: the link to their private copy (021 FR-014).
- Not checked: hover, pressed and focus looks, right-to-left text, long names in other languages, and a real device.
