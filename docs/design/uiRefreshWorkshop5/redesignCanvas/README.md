# Board builders for the cooking mode and recipe detail boards

These scripts drew boards that are now in `docs/design/canvases/`. Board comments cite them by file name.

| Script                              | Boards it draws                               | Run                                                                         |
| ----------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| `buildIngredientsAddTimerBoards.py` | cooking mode ingredients, add timer           | `python3 -I buildIngredientsAddTimerBoards.py <outDir>`                     |
| `buildDockRowBoards.py`             | cooking mode dock row                         | `python3 -I buildDockRowBoards.py <outDir>`                                 |
| `buildAlarmAndSnackbarBoards.py`    | alarm go to step, recipe detail exit snackbar | `python3 -I buildAlarmAndSnackbarBoards.py <outDir>`                        |
| `buildLeaveAndReturnBoards.py`      | cooking mode resume                           | run from the output folder; takes an optional measures JSON as its argument |

`themes.css`, `houseTabNative.html`, `houseTabWeb.html` and `houseTabWeb.css` are inputs the scripts read from this
folder. `doneRowCss.py` is a module the build scripts import.

The output is a starting point, not a byte-exact copy of what is on `main`. Only the ingredients boards of
`buildIngredientsAddTimerBoards.py` match. The others were edited after they were drawn: by two more scripts, `relabelContinueCooking.py`
(renamed the continue cooking label) and `s4aResumeCopy.py` (rewrote the resume copy, with a `--normalize` step), and by
review fixes. Those two scripts are lost: they were in a scratch folder that was wiped. Their effect is already in the
boards. Do not recreate them.

A board must carry only the CSS rules it draws. `boardDeadSelectors.test.ts` in `packages/tools/repoGuards` holds each
board's count of unused class selectors to a baseline that only falls, and refuses a new board that has any, so a new or
rebuilt board must enter with zero unused selectors. These builders copy a shared stylesheet whole, so each builder
prunes its boards through the board-css CLI (`boardPrune.py`), and exits non-zero if a board keeps residue. The pruner
never removes `@layer`, and it keeps a rule whose dead class sits only inside `:not()`; a builder whose board keeps one
writes the board, then exits 1. `buildPrivateFoodsBoards.py` also imports `mockupBoards`, which is not in the repo, so
it cannot run here.

These scripts sit outside the repo's Python checks (which cover `packages/`). Run the bug rules by hand after an edit:

    ruff check --select F,E9,B build*Boards.py boardPrune.py doneRowCss.py
