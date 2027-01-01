import { describe, expect, it } from 'vitest';
import { RecipeSourceType } from '@kitchensink/recipe-core';
import { Origin } from '@kitchensink/recipe-core/recipe-state';

import { resolveStatementProvenance } from '../provenancePolicy.js';
import {
    evidenceListOf,
    sourceConflictOfEvidence,
    statementRequiredOfEvidence,
    type EvidenceCapturePath,
} from '../sourceEvidence.js';
import type { ResolvedProvenance } from '../provenancePolicy.js';
import { STAFF_EVIDENCE_MATRIX } from '../__fixtures__/staffEvidenceMatrix.js';

/** The one row a provenance leaves, or `undefined` for none: the list helper read as the tests below ask the question. */
function evidenceRowOf(provenance: ResolvedProvenance, path: EvidenceCapturePath) {
    return evidenceListOf(provenance, path)[0];
}

const WEB = resolveStatementProvenance({ kind: 'public_web', citation: 'https://www.allrecipes.com/recipe/1/soup/' });
const BOOK = resolveStatementProvenance({ kind: 'book', citation: 'Joy of Cooking' });
const PAID = resolveStatementProvenance({ kind: 'paid_site', citation: 'Cook’s Illustrated' });
const OWN = resolveStatementProvenance({ kind: 'authored' });

function defined<T>(value: T | undefined): T {
    if (value === undefined) {
        throw new Error('fixture did not resolve');
    }

    return value;
}

describe('evidenceRowOf — the row a statement leaves behind', () => {
    it.each([
        [
            'a fragment',
            'https://www.allrecipes.com/recipe/1/soup/#comments',
            'https://www.allrecipes.com/recipe/1/soup',
        ],
        ['a bare #', 'https://www.allrecipes.com/recipe/1/soup/#', 'https://www.allrecipes.com/recipe/1/soup'],
        [
            'a fragment holding a ?',
            'https://www.allrecipes.com/recipe/1/soup/?a=1#x?y=2',
            'https://www.allrecipes.com/recipe/1/soup?a=1',
        ],
        [
            'a tracking parameter',
            'https://www.allrecipes.com/recipe/1/soup/?utm_source=mail',
            'https://www.allrecipes.com/recipe/1/soup',
        ],
    ])('keys a web source by its page, never by %s', (_label, address, key) => {
        const provenance = { ...defined(WEB), sourceUrl: address };

        const row = evidenceRowOf(provenance, 'editor');

        expect(row).toMatchObject({ sourceKey: key });
        // The stored address is what the cook stated; only the KEY is cut.
        expect(row).toMatchObject({ sourceUrl: address });
    });

    it('records a web statement with its address, key, site and kind', () => {
        expect(evidenceRowOf(defined(WEB), 'editor')).toEqual({
            capture: 'editorLink',
            sourceUrl: 'https://www.allrecipes.com/recipe/1/soup/',
            sourceKey: 'https://www.allrecipes.com/recipe/1/soup',
            sourceDomain: 'allrecipes.com',
            sourceKind: 'public_web',
        });
    });

    it('records a book the cook stated in the editor with the editorCitation capture, never editorLink', () => {
        expect(evidenceRowOf(defined(BOOK), 'editor')).toEqual({
            capture: 'editorCitation',
            sourceKind: 'book',
            citation: 'Joy of Cooking',
        });
    });

    it('records a paid site the cook stated in the editor with the editorCitation capture, never editorLink', () => {
        expect(evidenceRowOf(defined(PAID), 'editor')).toEqual({
            capture: 'editorCitation',
            sourceKind: 'paid_site',
            citation: 'Cook’s Illustrated',
        });
    });

    it('records a book by citation, with no address and no domain', () => {
        expect(evidenceRowOf(defined(BOOK), 'importFile')).toEqual({
            capture: 'importFile',
            sourceKind: 'book',
            citation: 'Joy of Cooking',
        });
    });

    it('records a paid site by citation alone', () => {
        expect(evidenceRowOf(defined(PAID), 'importFile')).toMatchObject({
            sourceKind: 'paid_site',
            citation: 'Cook’s Illustrated',
        });
    });

    it('records nothing for a recipe the cook says is their own, or for the curator’s text', () => {
        expect(evidenceRowOf(defined(OWN), 'editor')).toBeUndefined();
        expect(
            evidenceRowOf(
                {
                    sourceType: RecipeSourceType.IMPORTED_PUBLIC,
                    sourceUrl: 'https://gutenberg.org/x',
                    sourceAttribution: 'PG',
                    sourceKind: null,
                    statementKind: null,
                },
                'editor',
            ),
        ).toBeUndefined();
    });

    it('refuses a web provenance with no address: a defect in the caller, never a silent gap in the evidence', () => {
        expect(() => evidenceRowOf({ ...defined(WEB), sourceUrl: null }, 'editor')).toThrow(/address/u);
    });
});

describe('sourceConflictOfEvidence — the one call of the recipe-core predicate', () => {
    const OWN_RECIPE = { sourceType: RecipeSourceType.USER_CREATED, sourceKind: null } as const;

    it('holds a cook-written recipe whose web source was cleared', () => {
        expect(
            sourceConflictOfEvidence([{ sourceDomain: 'allrecipes.com', sourceKind: 'public_web' }], OWN_RECIPE),
        ).toBe(true);
    });

    it('does not hold a recipe with no evidence', () => {
        expect(sourceConflictOfEvidence([], OWN_RECIPE)).toBe(false);
    });

    it('passes no verified site claim: a domain is never exempt today', () => {
        expect(sourceConflictOfEvidence([{ sourceDomain: 'mysite.com', sourceKind: null }], OWN_RECIPE)).toBe(true);
    });
});

describe('evidenceListOf — none or one row', () => {
    it('is empty for a provenance that states no source, and one row for one that does', () => {
        expect(evidenceListOf(defined(OWN), 'editor')).toEqual([]);
        expect(evidenceListOf(defined(BOOK), 'editor')).toHaveLength(1);
    });
});

describe('sourceConflictOfEvidence — staff evidence (the AE7 matrix, ADR-0106)', () => {
    it.each(STAFF_EVIDENCE_MATRIX.map((row) => [row.name, row] as const))('%s', (_name, row) => {
        expect(sourceConflictOfEvidence(row.evidence, row.recipe)).toBe(row.conflict);
    });

    it('holds at least one row and releases at least one, so a rule that ignores every capture or none fails', () => {
        expect(new Set(STAFF_EVIDENCE_MATRIX.map((row) => row.conflict))).toEqual(new Set([true, false]));
    });
});

describe('statementRequiredOfEvidence — a public version owes no statement', () => {
    const pasted = { sourceType: RecipeSourceType.USER_CREATED, statementKind: null, contentPastedAt: '2026-12-01' };

    it.each([
        [Origin.ORIGIN_UNSTATED, true],
        [Origin.ORIGIN_COMMISE_WRITTEN, false],
    ])('pasted content on origin %s asks: %s', (origin, asks) => {
        expect(statementRequiredOfEvidence([], { ...pasted, origin })).toBe(asks);
    });
});
