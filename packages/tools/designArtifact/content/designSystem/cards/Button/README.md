The labelled action control. One filled `primary` per view.

Tiers: `primary` (action fill, white label), `secondary` (paper, `line-control` edge, ink label), `ghost` (`action-text` label, no surface), `destructive` (danger label; filled only in the confirm tone of a dialog). Sizes: `lg` 52, `md` 44, `sm` 36 visual px, all with a 44 px hit area. The glyph is required for all tiers but `ghost`. The label is the accessible name. A busy button shows a spinner and stays focusable on web.

## Button labels

- One line, always. If the label does not fit, the button shows a shorter label that was written for that language,
  for example "Next step" becomes "Next".
- Same height. Buttons in a row are the same height, and a button never grows taller because of its label. All
  buttons grow together with the person's text size.
- Never: a second line, an ellipsis, smaller text, or a button that goes off the screen. A button on a phone or tablet
  is never taller, and its label never bigger, than the same button on desktop. It may be wider: a full-width phone
  button is fine.
- Writing a short label: use the first words of the full label ("Start step 3" becomes "Start"), so the spoken name
  still starts with what the person sees. Keep it to one word where you can.
- If even the short label cannot fit, the designer chooses the fallback for that screen and writes it down.
