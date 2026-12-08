# ruff: noqa: E501  # CSS rules, HTML and copy strings stay whole lines so each reads as written.
"""Draw the RD2 action area on the four S3b and S4b figure sheets, and fix the S3b largest-text band (D14a, RD9e).

Luna's review of PR #568 (head 633452e6e), findings C1, C2 and C6:

- C1, C2: RecipeDetailExitSnackbarS3bMobile/Web and RecipeDetailDockS4bMobile/Web draw the recipe page in every figure,
  so they draw RD2's action area: Start cooking or Continue cooking (the one filled primary, full width), then Add to
  plan (the secondary pill, calendar glyph), then the quiet row (Edit recipe and the icon-only sun switch). On S4b the
  step line stays under Continue cooking, and a dock drawn in the page stays right under that line (S4b's own rule:
  the dock follows the Continue entry); Add to plan and the quiet row follow it. The four boards leave the
  `noActionArea` exceptions, so the layout checks hold them to RD2.
- C6: in the S3b largest-text figures (phone 320 and web 320 at 200 %), the page shows only the title lines that fit
  whole, at least 16 px above the snackbar, instead of being cut through the next item. The web caption says that the snackbar floats over
  the scrolling page (D21), so the band is a snapshot of the scrolled page, not reserved space.

Heights come from draw20261207RecipeDetailActionAreaHeights.json, measured by a render of the drawn boards.

Run once from the repository root on its parent commit 633452e6e (PR #568):
python3 docs/design/canvasScripts/draw20261207RecipeDetailActionArea.py
"""

import json
import re
from pathlib import Path

from draw20261128HiddenViewsBoards import _sub1, board_path, prune_dead_css

WEB, MOB = "recipeDetailWeb", "recipeDetailMobile"
SETS = Path(__file__).with_name("draw20261129RecipeDetailCanvasFixesBoardSets.json")
HEIGHTS = Path(__file__).with_name("draw20261207RecipeDetailActionAreaHeights.json")
BOARDS = {
    "RecipeDetailExitSnackbarS3bMobile": MOB,
    "RecipeDetailExitSnackbarS3bWeb": WEB,
    "RecipeDetailDockS4bMobile": MOB,
    "RecipeDetailDockS4bWeb": WEB,
}

CALENDAR = '<svg aria-hidden="true" class="ic" viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5"/></svg>'
PENCIL = '<svg aria-hidden="true" class="ic" viewBox="0 0 24 24"><path d="M15.5 5.5l3 3L9 18l-4 1 1-4z"/></svg>'
SUN = '<svg aria-hidden="true" class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><path d="M12 3.5v1.8M12 18.7v1.8M3.5 12h1.8M18.7 12h1.8M6 6l1.3 1.3M16.7 16.7 18 18M6 18l1.3-1.3M16.7 7.3 18 6"/></svg>'
PLAN = f'<a class="btn secondary planPill" href="#">{CALENDAR}Add to plan</a>'
QUIET = f'<div class="quietRow"><a href="#">{PENCIL}Edit recipe</a><a aria-checked="false" aria-label="Screen on" class="sunSwitch" href="#" role="switch">{SUN}</a></div>'

CSS = """
.rd .acts { display: flex; flex-direction: column; gap: 8px; }
.rd .acts .btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 44px; padding: 0 18px; border-radius: 999px; font-size: 16px; line-height: 24px; font-weight: 600; text-align: center; text-decoration: none; }
.rd .acts .primary { min-height: 52px; background: var(--action); color: var(--on-action); }
.rd .acts .secondary { background: var(--paper); color: var(--ink); box-shadow: inset 0 0 0 1px var(--line-divider); }
.rd .acts .ic { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.rd .acts .planPill .ic { color: var(--action-text); }
.rd .acts .quietRow { display: flex; align-items: center; gap: 18px; }
.rd .acts .quietRow a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--ink); text-decoration: none; }
.rd .acts .quietRow a .ic { width: 16px; height: 16px; color: var(--action-text); }
.rd .acts .quietRow .sunSwitch { margin-left: auto; width: 44px; justify-content: center; }
.rd .acts .quietRow .sunSwitch .ic { width: 20px; height: 20px; }
.rd .big .acts .btn, .rd .big .acts .quietRow a { font-size: 28px; line-height: 36px; }
.rd .big .acts .btn { min-height: 52px; padding: 4px 12px; }
.rd .big .acts .planPill .ic { width: 28px; height: 28px; }
.rd .big .acts .quietRow { gap: 12px; }
.rd .big .acts .quietRow a { min-height: 52px; }
.rd .big .acts .quietRow a .ic { width: 28px; height: 28px; }
.rd .big .acts .quietRow .sunSwitch { width: 48px; }
.rd .big .acts .quietRow .sunSwitch .ic { width: 40px; height: 40px; }
.rd .acts { max-width: 360px; }
"""

# C6: the largest-text S3b figure shows the page at its top, as the cook lands on it: only the title lines that fit
# whole, at least 16 px above the snackbar. The rest of the page (the action area, then the steps) is drawn but clipped
# at that line edge. Measured at 633452e6e plus this script: the title wraps to 4 lines of 64 px; the phone fits 3 whole,
# ending 63 px above the snackbar, and web 320 fits all 4, ending 17 px above it.
BAND = """
.rd .bandView { flex: none; display: flex; flex-direction: column; gap: 12px; overflow: hidden; }
"""
BAND_LINES = {False: 3, True: 4}

MOB_BAND_NOTE = " The page shows the title lines that fit whole, at least 16 px above the snackbar; Start cooking and the rest of the page are further down."
WEB_BAND_NOTE = (
    MOB_BAND_NOTE
    + " On web the snackbar floats over the scrolling page (D21), so the band above it is a snapshot of the scrolled page, not reserved space."
)


def s3b(s: str, web: bool) -> str:
    """Start cooking becomes the RD2 action area; the largest-text figure ends at a title line edge (C6)."""
    acts = f'<div class="acts"><a class="btn primary startCook" href="#">Start cooking</a>{PLAN}{QUIET}</div>'
    s, n = re.subn(r'<span class="xb-start">Start cooking</span>', acts, s)
    if n == 0:
        raise ValueError("no Start cooking pill")
    big = re.compile(
        r'(<div class="xb-scr big[^"]*"[^>]*>)<div class="xb-page">(.*?)</div>(<div class="xb-snack")', re.S
    )
    m = big.search(s)
    if m is None:
        raise ValueError("no largest-text figure")
    view = f'<div class="bandView" style="max-height: {BAND_LINES[web] * 64}px">{m[2]}</div>'
    s = s[: m.start()] + f'{m[1]}<div class="xb-page">{view}</div>{m[3]}' + s[m.end() :]
    note = WEB_BAND_NOTE if web else MOB_BAND_NOTE
    s = _sub1(
        r"(never clamped \(Luna D21\); the snackbar stays 8 px above the tab bar, and the page scrolls under it\.)",
        r"\g<1>" + note,
        s,
    )
    return s.replace("</style>", CSS + BAND + "</style>", 1)


def s4b(s: str) -> str:
    """The Continue entry becomes the RD2 action area; a dock drawn in the page stays right under the step line."""
    entry = re.compile(
        r'<div class="entry"><button type="button" class="fill t16">Continue cooking</button><p class="t14 muted">(Step\s\d+ of \d+)</p></div>'
        r'(<div style="margin:4px 0 8px"><section class="s4bDock.*?</section></div>)?',
        re.S,
    )
    count = 0

    def acts(m: re.Match[str]) -> str:
        nonlocal count
        count += 1
        step = f"s4bStep{count}"
        head = f'<a aria-describedby="{step}" class="btn primary startCook" href="#">Continue cooking</a><p class="t14 muted" id="{step}">{m[1]}</p>'
        if m[2] is None:
            return f'<div class="acts">{head}{PLAN}{QUIET}</div>'
        return f'<div class="acts">{head}</div>{m[2]}<div class="acts">{PLAN}{QUIET}</div>'

    s = entry.sub(acts, s)
    if count == 0:
        raise ValueError("no Continue entry")
    return s.replace("</style>", CSS + "</style>", 1)


def set_height(s: str, h: int) -> str:
    """The board's preview height."""
    return _sub1(r'("\$preview":\s?\{"width":\s?\d+,\s?"height":\s?)\d+', rf"\g<1>{h}", s)


def main() -> None:
    """Redraw the four boards, take them out of the noActionArea exceptions, and record their heights."""
    heights: dict[str, int] = json.loads(HEIGHTS.read_text()) if HEIGHTS.exists() else {}
    for name, canvas in BOARDS.items():
        f = board_path(canvas, name)
        s = f.read_text()
        s = _sub1(r'<div class="sheet">', '<div class="sheet rd">', s)
        s = s4b(s) if "DockS4b" in name else s3b(s, canvas == WEB)
        if name in heights:
            s = set_height(s, heights[name])
            cj = f.with_name("canvas.json")
            d = json.loads(cj.read_text())
            d["boards"][f"{name}.dc.html"]["h"] = heights[name]
            cj.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
        f.write_text(prune_dead_css(s))
    sets = json.loads(SETS.read_text())
    for name in BOARDS:
        del sets["noActionArea"][name]
    SETS.write_text(json.dumps(sets, indent=4, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
