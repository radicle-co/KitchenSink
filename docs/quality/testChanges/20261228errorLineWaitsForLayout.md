# Test change: the refused erase's error line waits for its layout (573-T1)

Row 4 of the phone list failed on Android at the largest text. The second line of the error was cut off above the Erase
button. The scroll went out at the moment of the mount. Android runs a scroll before it mounts the taller content of the
same batch. The line now sends its request at its first layout report. These blocks record the rows that change.

## The hook's rows

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/useNearestOnFirstLayout.native.test.tsx`

- kind: assertionEdit
- reason: The three old rows proved that the request goes out at mount. That is the fault. Rows L1 to L4 replace them.
  They prove the time of the request. L1: the line is mounted and has not reported its layout, so nothing is sent.
  L2: at the first report, one request goes out with the line's own node. L3: later reports have other heights, and
  the line re-renders, but the count stays at one request. L4: the line unmounts before the first report, so no request
  goes out. If it unmounts after the first report, one release goes out.
- coverage: the same file. The red run is the commit before the hook changes. In that run, L1 and L4 failed.
- reviewer: qse

## The erase dialog's footer rows

TEST-CHANGE: `packages/apps/commise/features/account/src/danger/__tests__/AccountEraseDialogFooter.native.test.tsx`

- kind: assertionEdit
- reason: Every row that counts `nearest` requests now reports a layout for the box around the line first (L5). Without
  that report, the rows that expect no request pass with any code. No `expect` line changed its value.
  One row has one new `expect`: the row about the first refused press. It expects no request before the line reports.
  One row is new: L1. It expects no request while the refused erase's
  line is mounted and has not reported. In the row about closing and opening the dialog again, the reopened line also
  reports its layout, so the row fails if the answer from the first opening survives the close.
- coverage: the same file. The red run is the commit before the hook changes. In that run, L1 and the row about the
  first refused press failed.
- reviewer: qse

## The mutants

Each mutant breaks the green code once. The named row fails with the named `expect`. Then the code goes back.

- Send at mount: the hook's rows L1 and L4 and the dialog's L1 fail. In L1 the `expect` is
  `expect(revealer).not.toHaveBeenCalled()`. It got one call.
- Send at every report: hook row L3 fails. Its `expect` is `toHaveBeenCalledTimes(1)`. It got three calls.
- No release: hook row L4 fails. Its `expect` is `toHaveBeenCalledTimes(1)` on the release. It got no call.
- The dialog does not wire `onLayout`: four footer rows fail, among them F9, "asks once when a press is refused",
  and the row about closing and opening the dialog. Each expects one request and gets none.
- The answer is kept above the opening: only the row about closing and opening the dialog fails. Its last `expect` is
  `nearestRequests()` equal to 1. It got 2.

## The pattern register

TEST-CHANGE: `packages/tools/repoGuards/__tests__/patternRegister.test.ts`

- kind: specialCase
- reason: Three lists follow from the review of this PR. The hook was renamed to `useNearestOnFirstLayout`, because its
  old name said the opposite of what it does now. Its `REF_MODULES` key and its reason changed with it. The native
  `AccountEraseDialog` nests the frame's parts, so it is now `@componentKind orchestration`. Its key left
  `TRIGGER4_PENDING`, a list that only shrinks. Its web leaf stays `render`, so its catalogue id joined
  `MIXED_KIND_IDS`. The web file is not touched. No assertion changed.
- coverage: the same file. The tests that read these lists failed before the edit and pass after it.
- reviewer: qse
