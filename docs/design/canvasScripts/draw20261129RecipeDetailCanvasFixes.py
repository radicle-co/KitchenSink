# ruff: noqa: E501  # Copy keeps the boards' typographic quotes; CSS rules, HTML and copy strings stay whole lines so each reads as written.
"""Redraw the recipe-detail boards to the owner's canvas comments of 2026-11-28 and 2026-11-29 (D14a).

recipeDetailMobile (iPhone 390, Android 384, iPad 820) and recipeDetailWeb (web 1280, 390). Decisions RD1 to RD8 in the
squad's recipeDetailCanvasFixes-designer.md; the checks are packages/tools/designArtifact/tests/e2e/boardLayoutChecks.ts.

- Action area (RD2, RD2a, RD3, RD6): Start cooking (the one filled primary), then Add to plan as a full-width secondary
  pill with the calendar glyph, then one quiet row: Edit recipe (the owner) or Save a copy (a signed-in reader) and the
  icon-only sun switch named "Screen on". The btnPair boards draw the page behind a menu, sheet or lightbox, so they
  gain Start cooking and the pill too. Signed out (the ReportSignIn boards and the States panels), the row is the sun
  switch only. On iPad 820 the pill moves to the end of the right column, under Nutrition.
- Credit (RD7, RD7a, RD7b, RD7c): a public version shows only "Written by Commise" and a question-mark button named
  "About this recipe". Report a problem and See my copy stay visible. The AI note, the source and the licence
  move into the details, AI note first. New boards draw the details open: the house bottom sheet on iPhone, Android,
  iPad and web 390 (light; iPhone also dark), and the anchored popover on web 1280 (on hover, and on keyboard focus
  with the ring). The States boards draw each state's details in a box under its credit line. The private-import
  credit ("Saved from …") is the cook's private copy and is unchanged.
- RD1: the scrolled phone bar is one row (back, title, Start cooking, More), and inside a device frame the top bar
  starts at the status bar (padding 0, height 56) instead of padding a second status bar.
- RD1b: the converter's inline `gap: 0px` on `bodyCols` and `topCols` goes, so the class gap separates the columns.
- RD4: the S3b snackbar keeps 12 px of page above it (owner: "we need some bottom padding"); at the largest text the
  page still scrolls under it.
- KTD-7: RecipeDetailActionsNarrow (web 320, iPhone SE 320) draws the action area at the default text size and at the
  largest (2x: 200 % on web, the largest system text on the phone).

Heights (board -> px) come from draw20261129RecipeDetailCanvasFixesHeights.json, measured by a render of the drawn
boards; a changed board with no entry keeps its height, a new board with no entry stops the run.

Run once from the repository root on its parent commit b96f80e78 (branch docs/d14RecipeDetailCanvasFixes):
python3 docs/design/canvasScripts/draw20261129RecipeDetailCanvasFixes.py
"""

import json
import re
from pathlib import Path

from draw20261128HiddenViewsBoards import _search, _sub1, board_path, element_end, prune_dead_css

ROOT = Path("docs/design/canvases")
WEB, MOB = "recipeDetailWeb", "recipeDetailMobile"
HEIGHTS = Path(__file__).with_name("draw20261129RecipeDetailCanvasFixesHeights.json")

# One list of the boards the layout checks treat as exceptions, shared with renderRepoCanvases.e2e.test.ts.
BOARD_SETS = json.loads(Path(__file__).with_name("draw20261129RecipeDetailCanvasFixesBoardSets.json").read_text())
SIGNED_OUT = set(BOARD_SETS["signedOut"])

CALENDAR = '<symbol id="calendar" viewBox="0 0 24 24"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5" /></symbol>'
CIRCLE_HELP = '<symbol id="circleHelp" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.9.8c0 1.7-2.5 2.4-2.5 2.4M12 16.6h.01" /></symbol>'

D14_CSS = """
.rd .planPill { margin-top: 8px; width: 100%; }
.rd .planPill .ic { color: var(--action-text); }
.rd .quietRow { margin-top: 4px; display: flex; align-items: center; gap: 18px; }
.rd .quietRow a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 16px; font-weight: 600; color: var(--ink); }
.rd .quietRow a .ic { width: 16px; height: 16px; color: var(--action-text); }
.rd .quietRow .sunSwitch { margin-left: auto; width: 44px; justify-content: center; }
.rd .quietRow .sunSwitch .ic { width: 20px; height: 20px; }
.rd .credit .creditLine { display: flex; align-items: center; gap: 2px; margin: 0; font: 600 16px/24px var(--font-body); color: var(--ink); }
.rd .helpBtn { width: 44px; height: 44px; margin: -10px 0; padding: 0; border: 0; border-radius: 22px; background: none; display: inline-flex; align-items: center; justify-content: center; color: var(--action-text); }
.rd .helpBtn .ic { width: 20px; height: 20px; }
.rd .helpBtn.focusRing { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
.rd .credit.aboutBody { margin: 0; }
.rd .credit.popHost { position: relative; }
.rd .aboutPop { position: absolute; left: 0; top: 36px; z-index: 6; width: 320px; padding: 12px 16px 16px; border-radius: 16px; background: var(--paper-overlay); box-shadow: var(--shadow-xl); display: grid; gap: 8px; }
.rd .aboutPop h2 { font: 600 16px/24px var(--font-body); }
.rd .aboutPop.aboutOpen { position: static; width: auto; margin-top: 8px; }
.rd .aboutOpen .dlgHead { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.rd .aboutOpen .xBtn { width: 44px; height: 44px; margin: -10px -12px -10px 0; display: inline-flex; align-items: center; justify-content: center; color: var(--ink); }
.rd .aboutOpen .xBtn .ic { width: 20px; height: 20px; }
.rd .aboutOpen.asSheet { border-radius: 16px 16px 0 0; padding-top: 8px; }
.rd .asSheet .sheetGrab { width: 36px; height: 4px; border-radius: 2px; background: var(--line-control); justify-self: center; }
.nv-device .rd .topBar { padding-top: 0; height: 56px; }
.nv-device .rd .vscrim { top: 56px; }
.nv-ios .rd > .sStack { padding-top: 63px; }
.rd .largeText .rTitle { font-size: 56px; line-height: 64px; }
.rd .largeText .startCook, .rd .largeText .planPill, .rd .largeText .quietRow a { height: auto; min-height: 52px; font-size: 32px; line-height: 40px; }
.rd .largeText .quietRow { gap: 12px; }
.rd .largeText .planPill .ic, .rd .largeText .quietRow a .ic { width: 32px; height: 32px; }
.rd .largeText .quietRow .sunSwitch { width: 48px; }
.rd .largeText .quietRow .sunSwitch .ic { width: 40px; height: 40px; }
"""

GLYPH = {"Edit recipe": "pencil", "Save a copy": "copy"}
START = '<a class="btn primary startCook solo" href="#">Start cooking</a>'
PLAN = '<a class="btn secondary planPill" href="#"><svg aria-hidden="true" class="ic sm"><use href="#calendar"></use></svg>Add to plan</a>'
SUN = '<a aria-checked="false" aria-label="Screen on" class="sunSwitch" href="#" role="switch"><svg aria-hidden="true" class="ic"><use href="#sun"></use></svg></a>'
HELP = '<button aria-controls="aboutSource" aria-expanded="{expanded}" aria-label="About this recipe" class="helpBtn{ring}" type="button"><svg aria-hidden="true" class="ic"><use href="#circleHelp"></use></svg></button>'
ABOUT = "About this recipe"
CLOSE = '<a aria-label="Close about this recipe" class="xBtn" href="#"><svg aria-hidden="true" class="ic"><use href="#x"></use></svg></a>'

ROW = re.compile(r'<div class="(quietActs|btnPair)"([^>]*)>(.*?)</div>', re.S)
ANCHOR = re.compile(r"<a\b[^>]*>(.*?)</a\s*>", re.S)
CREDIT = re.compile(r'<div class="credit( tight)?"([^>]*)>(.*?)</div>', re.S)
PARA = re.compile(r"<p\b[^>]*>.*?</p>", re.S)


def text(html: str) -> str:
    """The words of a fragment, spaces collapsed."""
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html)).strip()


def quiet_row(own: list[str], attrs: str = "") -> str:
    """Edit recipe or Save a copy (when the viewer may), then the sun switch."""
    links = "".join(
        f'<a href="#"><svg aria-hidden="true" class="ic sm"><use href="#{GLYPH[k]}"></use></svg>{k}</a>' for k in own
    )
    return f'<div class="quietRow"{attrs}>{links}{SUN}</div>'


def actions(s: str, name: str) -> str:
    """RD2, RD2a, RD3, RD6: every action row on the board, by the labels it draws."""

    def row(m: re.Match[str]) -> str:
        labels = [text(a) for a in ANCHOR.findall(m[3])]
        own = [k for k in labels if k in GLYPH]
        signed_out = name in SIGNED_OUT or labels == ["Screen on"]
        if signed_out:
            return quiet_row([], m[2])
        lead = START if m[1] == "btnPair" else ""
        return lead + PLAN + quiet_row(own)

    return ROW.sub(row, s)


def scaled_actions(s: str) -> str:
    """RD2 on every screen (owner): the scaled excerpt draws the action area under its facts strip."""
    start = _search(r'<div class="facts tnum"', s).start()
    end = element_end(s, start, "div")
    s = s[:end] + START + PLAN + quiet_row(["Edit recipe"]) + s[end:]
    # The excerpt never drew the header, so it lacks the full page's Start cooking rule.
    rule = ".rd .startCook.solo { margin-top: 16px; width: 100%; height: 52px; border-radius: 26px; }\n"
    return _sub1(r"</style>", rule + "</style>", s)


def ipad_plan(s: str) -> str:
    """IPad 820: the pill moves to the end of the right column, under Nutrition (owner, RecipeDetailIpad820)."""
    if PLAN not in s or 'class="topCols"' not in s:
        return s
    s = s.replace(PLAN, "", 1)
    top = _search(r'<div class="topCols"[^>]*>', s)
    first = _search(r"<div\b", s[top.end() :]).start() + top.end()
    second = _search(r"<div\b", s[element_end(s, first, "div") :]).start() + element_end(s, first, "div")
    end = element_end(s, second, "div") - len("</div>")
    return s[:end] + PLAN + s[end:]


def details(paras: list[str]) -> str:
    """The lines the question mark opens, the AI note first (RD7a)."""
    ai = [p for p in paras if "with AI" in p]
    return "".join(ai + [p for p in paras if p not in ai])


def credit(s: str) -> str:
    """RD7: a public credit keeps "Written by Commise", the question mark and its visible rows; the rest is details."""
    panels: list[re.Match[str]] = []

    def one(m: re.Match[str]) -> str:
        paras = PARA.findall(m[3])
        if not any("Commise" in text(p) for p in paras) or "Saved from" in m[3]:
            return m[0]
        keep = [p for p in paras if text(p) in ("Report a problem", "See my copy")]
        rest = [p for p in paras if p not in keep and text(p) != "Written by Commise"]
        line = (
            f'<p class="creditLine">Written by Commise{HELP.format(expanded="true" if m[1] else "false", ring="")}</p>'
        )
        head = f'<div class="credit{m[1] or ""}"{m[2]}>{line}{"".join(keep)}</div>'
        if m[1]:
            # A States panel draws its details open, in the raised About surface, never as an inline section; each
            # panel's surface has its own id.
            panels.append(m)
            ref = f"aboutSource{len(panels)}"
            pop = f'<div aria-label="{ABOUT}" class="aboutPop aboutOpen" id="{ref}" role="dialog">'
            return (
                head.replace('aria-controls="aboutSource"', f'aria-controls="{ref}"')
                + f'{pop}<div class="dlgHead"><h2>{ABOUT}</h2>{CLOSE}</div><div class="credit aboutBody">{details(rest)}</div></div>'
            )
        return head + f"<!--details:{details(rest)}-->"

    return CREDIT.sub(one, s)


def states_captions(s: str, name: str) -> str:
    """The States boards: the loading credit now reserves one line, and the details sit in the box."""
    s = s.replace("Loading: the credit block reserves 3 lines", "Loading: the credit reserves its one line")
    s = s.replace("Paid site: no “Based on” line", "Paid site: the details have no “Based on” line")
    # Each panel that draws its credit says the details are open.
    s = re.sub(
        r'(<p class="sCap">)((?:(?!</p>).)*)(</p><div class="sPanel">(?:(?!class="sCap").)*?aria-expanded="true")',
        r"\g<1>\g<2> (details open)\g<3>",
        s,
        flags=re.S,
    )
    if not name.endswith("Web1280"):
        # RD7b, RD7c: below 600 px the details open as the bottom sheet (owner "Sheet from the bottom"), so the
        # panel draws the sheet's surface: top corners only and the grab handle.
        s = s.replace('class="aboutPop aboutOpen"', 'class="aboutPop aboutOpen asSheet"')
        s = re.sub(
            r'(class="aboutPop aboutOpen asSheet"[^>]*>)', r'\1<div aria-hidden="true" class="sheetGrab"></div>', s
        )
        s = s.replace(" (details open)", " (details open, in the bottom sheet)")
    skel = _search(r'(<div class="credit" aria-hidden="true"[^>]*>)(.*?</div>)(\s*</div>)', s, re.S)
    first = _search(r'<div class="skel"[^>]*></div>', skel[2])[0]
    return (
        s[: skel.start()]
        + skel[1]
        + first.replace("width:92%", "width:40%").replace("height:20px", "height:24px")
        + skel[3]
        + s[skel.end() :]
    )


def scrolled_bar(s: str) -> str:
    """RD1: one row, back, title, Start cooking, More; the converter had boxed the first three into 44 px."""
    start = _search(r'<div class="topBar withCook"[^>]*>', s)
    end = element_end(s, start.start(), "div")
    old = s[start.start() : end]
    back = _search(r'<a aria-label="Back[^"]*" class="btnC".*?</a>', old, re.S)[0]
    title = _search(r'<p class="barTitle dish"[^>]*>.*?</p>', old, re.S)[0]
    more = _search(r'<a aria-label="More actions" class="btnC" href="#"[^>]*>.*?</a>', old, re.S)[0]
    cook = '<a class="btn primary barCook" href="#" style="flex: none">Start cooking</a>'
    bar = f'<div class="topBar withCook" style="display: flex; flex-direction: row; align-items: center">{back}{title}{cook}{more}</div>'
    return s[: start.start()] + bar + s[end:]


def column_gaps(s: str) -> str:
    """RD1b: the class gap separates the columns, so the converter's inline `gap: 0px` goes wherever it sits."""

    def drop(m: re.Match[str]) -> str:
        decls = [d.strip() for d in m[2].split(";") if d.strip() and d.strip() != "gap: 0px"]
        return f'{m[1]}{"; ".join(decls)}"'

    return re.sub(r'(<div class="(?:bodyCols|topCols)[^"]*" style=")([^"]*)"', drop, s)


def snackbar(s: str) -> str:
    """RD4: 12 px between the page and the snackbar; at the largest text (2x) the page scrolls under it."""
    return _sub1(r"(\.xb-snack \{ flex: none; margin: )0 12px 8px;", r"\g<1>12px 12px 8px;", s)


def with_sprite_and_rules(s: str) -> str:
    """The calendar and question-mark glyphs (if missing) and the D14 rules."""
    for sid, sym in (("calendar", CALENDAR), ("circleHelp", CIRCLE_HELP)):
        if f'id="{sid}"' not in s:
            s = s.replace("</defs>", sym + "</defs>", 1)
    return s.replace("</style>", D14_CSS + "</style>", 1)


def set_height(s: str, h: int) -> str:
    """Resize a board: preview, a fixed `.rd` height, a device frame's floor."""
    s = re.sub(r'("\$preview":\s?\{"width":\s?\d+,\s?"height":\s?)\d+', rf"\g<1>{h}", s)
    s = re.sub(r'(<div [^>]*class="rd"[^>]*style="width: \d+px; )height: \d+px', rf"\g<1>height: {h}px", s, count=1)
    return re.sub(
        r'(class="nv-device[^"]*" style="width: \d+px; )min-height: \d+px', rf"\g<1>min-height: {h}px", s, count=1
    )


def drop_details(s: str) -> str:
    """A closed board carries no details."""
    return re.sub(r"<!--details:.*?-->", "", s, flags=re.S)


def take_details(s: str) -> str:
    """The details of the board's first public credit."""
    return _search(r"<!--details:(.*?)-->", s, re.S)[1]


def sheet_board(page: str, donor: str, dark: bool) -> str:
    """RD7b, RD7c: the page in a viewport with the house bottom sheet open on the details."""
    body = take_details(page)
    s = drop_details(page).replace(HELP.format(expanded="false", ring=""), HELP.format(expanded="true", ring=""), 1)
    frame = _search(r'<div [^>]*class="scrim"[^>]*></div>\s*<div [^>]*class="bsheet"[^>]*>', donor)
    tag = _search(r'<div [^>]*class="bsheet"[^>]*>', frame[0])[0].replace(
        "<div ", '<div id="aboutSource" aria-label="About this recipe" ', 1
    )
    sheet = f'<div aria-hidden="true" class="scrim"></div>{tag}<div aria-hidden="true" class="grab"></div><div class="dlgHead"><h2>{ABOUT}</h2>{CLOSE}</div><div class="credit aboutBody">{body}</div></div>'
    device = re.search(r'<div class="nv-device[^>]*>', donor)
    if device:
        s = _sub1(r'<div class="nv-device[^>]*>', device[0], s)
        for pat in (r'<nav class="nv-tabbar"[^>]*>', r'<div class="nv-inset nv-bottom"[^>]*>'):
            s = _sub1(pat, _search(pat, donor)[0], s)
    rd = _search(r'<div [^>]*class="rd"[^>]*>', s)
    end = element_end(s, rd.start(), "div") - len("</div>")
    s = s[:end] + sheet + s[end:]
    if dark:
        s = _sub1(r'<div ([^>]*)class="rd"', r'<div \1data-theme="dark" class="rd"', s)
    return s


def popover_board(page: str, focus: bool) -> str:
    """RD7, RD7b: web from 600, the anchored popover, opened by hover or (with the ring) by keyboard focus."""
    body = take_details(page)
    s = drop_details(page)
    pop = f'<div aria-label="{ABOUT}" class="aboutPop" id="aboutSource" role="dialog"><div class="dlgHead"><h2>{ABOUT}</h2>{CLOSE}</div><div class="credit aboutBody">{body}</div></div>'
    s = s.replace(
        HELP.format(expanded="false", ring=""), HELP.format(expanded="true", ring=" focusRing" if focus else ""), 1
    )
    line = _search(r'<div class="credit"([^>]*)><p class="creditLine">.*?</p>', s, re.S)
    return (
        s[: line.start()]
        + f'<div class="credit popHost"{line[1]}>'
        + line[0][len(f'<div class="credit"{line[1]}>') :]
        + pop
        + s[line.end() :]
    )


def narrow_board(host: str, width: int, large: str) -> str:
    """KTD-7: the action area at 320, at the default text size and at the largest (2x), with the page's 16 px gutters."""
    area = START + PLAN + quiet_row(["Edit recipe"])
    panel = '<div><p class="sCap">{cap}</p><div class="{big}"><h1 class="rTitle dish titleGap">Lemon and thyme roast chicken</h1>{area}</div></div>'
    stack = (
        '<div class="sStack">'
        + panel.format(cap="320 px, default text", big="", area=area)
        + panel.format(cap=f"320 px, {large}", big=" largeText", area=area)
        + "</div>"
    )
    st = _search(r'<div class="sStack">', host)
    end = element_end(host, st.start(), "div")
    s = host[: st.start()] + stack + host[end:]
    s = re.sub(r'(class="rd"[^>]*style="width: )\d+px', rf"\g<1>{width}px", s, count=1)
    s = re.sub(r'(class="nv-device[^"]*" style="width: )\d+px', rf"\g<1>{width}px", s, count=1)
    return re.sub(r'("\$preview":\s?\{"width":\s?)\d+', rf"\g<1>{width}", s)


def retitle(s: str, name: str, title: str) -> str:
    """A new board's name and title."""
    s = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", s, count=1)
    return re.sub(r'data-board="[^"]*"', f'data-board="{name}"', s)


NEW = {
    WEB: [
        (
            "RecipePublicVersionAboutOpenWeb390",
            "RecipePublicVersionWeb390",
            "sheet",
            "RecipeDetailReaderMenuWeb390",
            False,
            390,
            "Recipe detail, public version, about this recipe open (web, 390)",
        ),
        (
            "RecipePublicVersionAboutHoverWeb1280",
            "RecipePublicVersionWeb1280",
            "hover",
            None,
            False,
            1280,
            "Recipe detail, public version, about this recipe on hover (web, 1280)",
        ),
        (
            "RecipePublicVersionAboutFocusWeb1280",
            "RecipePublicVersionWeb1280",
            "focus",
            None,
            False,
            1280,
            "Recipe detail, public version, about this recipe from keyboard focus (web, 1280)",
        ),
        (
            "RecipeDetailActionsNarrowWeb320",
            "RecipePublicVersionStatesWeb390",
            "narrow",
            None,
            False,
            320,
            "Recipe detail, the action area at 320 px (web, 320)",
        ),
    ],
    MOB: [
        (
            "RecipePublicVersionAboutOpenIphone390",
            "RecipePublicVersionIphone390",
            "sheet",
            "RecipeDetailReaderMenuIphone390",
            False,
            390,
            "Recipe detail, public version, about this recipe open (mobile, iPhone 390)",
        ),
        (
            "RecipePublicVersionAboutOpenDarkIphone390",
            "RecipePublicVersionIphone390",
            "sheet",
            "RecipeDetailReaderMenuIphone390",
            True,
            390,
            "Recipe detail, public version, about this recipe open, dark theme (mobile, iPhone 390)",
        ),
        (
            "RecipePublicVersionAboutOpenAndroid384",
            "RecipePublicVersionAndroid384",
            "sheet",
            "RecipeDetailReaderMenuAndroid384",
            False,
            384,
            "Recipe detail, public version, about this recipe open (mobile, Android 384)",
        ),
        (
            "RecipePublicVersionAboutOpenIpad820",
            "RecipePublicVersionIpad820",
            "sheet",
            "RecipeDetailReaderMenuIpad820",
            False,
            820,
            "Recipe detail, public version, about this recipe open (mobile, iPad 820)",
        ),
        (
            "RecipeDetailActionsNarrowIphone320",
            "RecipePublicVersionStatesIphone390",
            "narrow",
            None,
            False,
            320,
            "Recipe detail, the action area at 320 px (mobile, iPhone SE 320)",
        ),
    ],
}


def place(canvas: str, made: list[tuple[str, int, int, str]], heights: dict[str, int]) -> None:
    """New boards in a row under a titled note at the bottom; changed boards take their measured heights."""
    cj = ROOT / canvas / "project" / "canvas.json"
    d = json.loads(cj.read_text())
    for key, b in d["boards"].items():
        name = key.removesuffix(".dc.html")
        if name in heights and key.endswith(".dc.html") and name not in {m[0] for m in made}:
            b["h"] = heights[name]
    y = max(b["y"] + b["h"] for b in d["boards"].values()) + 400
    d["notes"][f"rowD14{canvas}"] = {
        "x": 0,
        "y": y,
        "text": "About this recipe, and the action area at 320 px (D14)",
        "kind": "title1",
        "maxW": 2400,
    }
    x, y = 0, y + 260
    for name, w, h, title in made:
        key = f"{name}.dc.html"
        d["boards"][key] = {"x": x, "y": y, "w": w, "h": h, "title": title}
        if key not in d["order"]:
            d["order"].append(key)
        x += w + 80
    cj.write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")


def main() -> None:
    """Redraw every board of the two canvases, then draw the new ones and lay out each canvas.json."""
    heights: dict[str, int] = json.loads(HEIGHTS.read_text()) if HEIGHTS.exists() else {}
    drawn: dict[str, str] = {}
    for canvas in (WEB, MOB):
        for f in sorted((ROOT / canvas / "project").glob("*.dc.html")):
            name = f.name.removesuffix(".dc.html")
            old = f.read_text()
            s = credit(ipad_plan(actions(old, name)) if name.endswith("Ipad820") else actions(old, name))
            if canvas == MOB and name.startswith("RecipeDetailScrolled"):
                s = scrolled_bar(s) if 'class="topBar withCook"' in s else s
            if name.startswith("RecipeDetailScaled"):
                s = scaled_actions(s)
            if name.startswith("RecipePublicVersionStates"):
                s = states_captions(s, name)
            if name.startswith("RecipeDetailExitSnackbarS3b"):
                s = snackbar(s)
            s = column_gaps(s)
            drawn[f"{canvas}/{name}"] = s
            # RD1: a top bar inside a device frame starts at the status bar, on every board that draws one.
            inset = canvas == MOB and 'class="topBar' in old
            if inset:
                # The bar lost 47 px (103 to 56), so the pinned pill and the page under it move up by the same.
                s = s.replace("position: absolute; top: 111px;", "position: absolute; top: 64px;", 1)
                s = s.replace(
                    "position: absolute; left: 0; right: 0; top: 183px;",
                    "position: absolute; left: 0; right: 0; top: 136px;",
                    1,
                )
                s = s.replace(
                    "position: absolute; left: 12px; right: 12px; top: 183px;",
                    "position: absolute; left: 12px; right: 12px; top: 136px;",
                    1,
                )
            if s != old or inset:
                s = with_sprite_and_rules(s)
                if name in heights:
                    s = set_height(s, heights[name])
                f.write_text(prune_dead_css(drop_details(s)))
    for canvas, boards in NEW.items():
        made = []
        for name, host, kind, donor, dark, width, title in boards:
            page = with_sprite_and_rules(drawn[f"{canvas}/{host}"])
            if kind == "sheet" and donor is not None:
                s = sheet_board(page, board_path(canvas, donor).read_text(), dark)
            elif kind in ("hover", "focus"):
                s = popover_board(page, kind == "focus")
            else:
                s = narrow_board(
                    drop_details(page), width, "text at 200 %" if canvas == WEB else "the largest system text (2x)"
                )
            h = heights.get(name)
            if h is None and HEIGHTS.exists():
                raise ValueError(f"no height for {name}")
            h = h or 844
            board_path(canvas, name).write_text(prune_dead_css(set_height(retitle(s, name, title), h)))
            made.append((name, width, h, title))
        place(canvas, made, heights)


if __name__ == "__main__":
    main()
