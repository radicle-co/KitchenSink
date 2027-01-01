# Test change: the short words of the cooking timer lines are registered (0019-P4)

TEST-CHANGE: `packages/apps/commise/ui/src/button/__tests__/shortButtonLabels.test.ts` blob=df22f41069760662a201f51a951aa450807947e4

- kind: assertionEdit
- reason: two new message keys end in `Short`. Each is a status line under a step and names no control, so each is registered as no label.
- coverage: this file, whose register must equal the keys that end in `Short`. No other row and no assertion changed. The register test turns red if a key that ends in `Short` has no row, or if a row names a key that is gone.
- reviewer: qse
