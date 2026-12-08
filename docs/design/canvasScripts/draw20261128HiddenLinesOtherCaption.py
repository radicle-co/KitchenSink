"""Rename the `other` caption on the RecipeDetailHiddenLines boards (hiddenViews HV-H3b).

After PR 5 (#553) a from-person recipe whose hold staff cleared is still hidden, and its owner sees the chip with no
line. The `other` caption on the web 390 and iPhone 390 boards now names that case instead of "a reason this app
version does not know". The drawing does not change: the chip alone, no line.

Pull request #562. Run once from the repository root on its parent commit 98d3d8c9f (branch docs/hiddenLinesCaption):
python3 docs/design/canvasScripts/draw20261128HiddenLinesOtherCaption.py
"""

from pathlib import Path

BOARDS = [
    Path("docs/design/canvases/recipeDetailWeb/project/RecipeDetailHiddenLinesWeb390.dc.html"),
    Path("docs/design/canvases/recipeDetailMobile/project/RecipeDetailHiddenLinesIphone390.dc.html"),
]
OLD = "Owner, a reason this app version does not know (other, or an unknown value): the chip alone, no line"
NEW = (
    "Owner, a reason with no line (other, for example a from-person recipe after a clear, or an unknown value):"
    " the chip alone, no line"
)

for board in BOARDS:
    text = board.read_text(encoding="utf-8")
    # The caption is drawn twice on each board: the group's accessible name and the visible note.
    if text.count(OLD) != 2:
        raise SystemExit(f"{board}: expected the caption twice, found {text.count(OLD)}")
    board.write_text(text.replace(OLD, NEW), encoding="utf-8")
