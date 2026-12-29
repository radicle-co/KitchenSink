import type { IngredientQuantity } from '../ingredientQuantity.js';
import type { HexDigest } from '../resolution/verificationKey.js';
import type { OutputLanguage } from './outputLanguage.js';

export interface DigestedIngredient {
    readonly quantity: IngredientQuantity;
    readonly unit: string;
    readonly displayText: string | null;
    readonly foodLookupId: string;
    readonly note: string | null;
    readonly preparation: string | null;
}

export interface DigestedContent {
    readonly language: OutputLanguage;
    readonly steps: readonly string[];
    readonly ingredients: readonly DigestedIngredient[];
}

export function hasText(line: string): boolean {
    throw new Error(`not built: ${line.length.toString()}`);
}

export function contentDigest(content: DigestedContent, hexDigest: HexDigest): string {
    throw new Error(`not built: ${hexDigest(content.language)}`);
}
