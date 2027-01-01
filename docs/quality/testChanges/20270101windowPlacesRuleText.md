# Test change: the constitution's version row follows the named-place sentence (0021-W1)

TEST-CHANGE: `packages/tools/repoGuards/__tests__/noBehaviourPropsRuleText.test.ts` blob=d7394fde9e10637cc42b4007f188dfb2ed7eb4b8

- kind: assertionEdit
- reason: the owner approved one added sentence in the component law, which is a MINOR constitution step, so the exact version moves from 3.0.0 to 3.1.0.
- coverage: this file. The row still asks for one exact version. The 3.0.0 sync-entry rows are unchanged, and the new rows hold the sentence in both places.
- reviewer: qse
