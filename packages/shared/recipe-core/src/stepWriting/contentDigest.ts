/**
 * The content digest: whether a saved recipe changed since steps were written from it.
 *
 * It covers the language, the steps and the ingredient lines, and nothing else. The bytes it hashes are
 * `JSON.stringify({ v, lang, steps, ingredients })` in that field order, and they are permanent once a digest is
 * stored: any change to them is a new `v`, and every stored digest is then out of date.
 *
 * Left out, each because no written step depends on it, or it is not what the cook wrote:
 * - the title, the photo and the number of servings: written steps do not change with them;
 * - a section label: a heading over lines, not part of one;
 * - a step's own timer: the writer does not read it;
 * - the source line and the stated measure: the record of an import, not the line as it stands;
 * - the cook's nutrition numbers: no step states them;
 * - the writer's version: a new writer does not change the recipe.
 *
 * **Which steps.** A step counts when {@link hasText} is true for it. A caller that numbers or chooses source steps
 * uses the same function, or a blank step added in the middle keeps the digest and moves every later number.
 *
 * **Known limit: a line with no display text is known by the id of its food** (`food_lookups.id`). The id can change
 * when the cook changed nothing: a food lookup that failed and later finds its food moves the line to it, and a
 * restored version whose food is gone gets a new one. A declared name that is taken out and typed again gets a new id
 * too. A new name for the same food in the catalog changes nothing.
 *
 * @pattern Content-addressed key with an injected hash
 */
import { z } from 'zod';

import type { IngredientQuantity } from '../ingredientQuantity.js';
import type { HexDigest } from '../resolution/verificationKey.js';
import type { OutputLanguage } from './outputLanguage.js';

/**
 * One ingredient line of a saved row.
 *
 * `quantity` is read from the columns by the one adapter, `quantityFromColumns` in recipe-service, never from a request:
 * the columns hold three decimals, and a request can hold more. A caller outside recipe-service needs that adapter moved
 * to a shared package, not a second copy of it.
 */
export interface DigestedIngredient {
    readonly quantity: IngredientQuantity;
    readonly unit: string;
    readonly displayText: string | null;
    /** `food_lookups.id`, read only when there is no display text. */
    readonly foodLookupId: string;
    readonly note: string | null;
    readonly preparation: string | null;
}

/** What the digest covers. */
export interface DigestedContent {
    /**
     * A language that was decided and stored for the recipe, never detected again for a comparison: a better detector
     * would make unchanged recipes out of date. With no stored language there is no digest.
     */
    readonly language: OutputLanguage;
    readonly steps: readonly string[];
    readonly ingredients: readonly DigestedIngredient[];
}

const contentDigestSchema = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .brand<'ContentDigest'>();

/** 64 lower-case hex digits. */
export type ContentDigest = z.infer<typeof contentDigestSchema>;

/**
 * The one form of a text: NFC, each run of white space one space, none at the ends. Pure.
 *
 * Not NFKC, which reads "1½" and "11⁄2" as one. Not `\s` or `trim()`, which remove U+FEFF and keep U+0085.
 */
function tidy(text: string): string {
    return text
        .normalize('NFC')
        .replace(/\p{White_Space}+/gu, ' ')
        .replace(/^ | $/g, '');
}

/** A text that may be absent: `null` when nothing is left of it. Pure. */
function tidyOrNull(text: string | null): string | null {
    const tidied = tidy(text ?? '');

    return tidied === '' ? null : tidied;
}

/**
 * Whether a step holds anything but white space. Pure.
 *
 * @param line - The step as saved.
 * @returns `true` when the digest keeps it.
 */
export function hasText(line: string): boolean {
    return tidy(line) !== '';
}

/**
 * An amount as the column holds it. Pure.
 *
 * Never rounded: the database can round a middle value the other way.
 *
 * @throws {RangeError} When the value is not finite, which JSON would write as "no amount", or has a fourth decimal.
 */
function storedAmount(value: number, field: 'quantity' | 'quantityHigh'): number {
    if (!Number.isFinite(value) || Number(value.toFixed(3)) !== value) {
        throw new RangeError(`${field} must be a finite number with no more than three decimals`);
    }

    return value;
}

/** The two amount fields of a line. Pure. */
function amountFields(quantity: IngredientQuantity): { quantity: number | null; quantityHigh: number | null } {
    switch (quantity.kind) {
        case 'exact':
            return { quantity: storedAmount(quantity.value, 'quantity'), quantityHigh: null };
        case 'range':
            return {
                quantity: storedAmount(quantity.low, 'quantity'),
                quantityHigh: storedAmount(quantity.high, 'quantityHigh'),
            };
        case 'absent':
            return { quantity: null, quantityHigh: null };
    }
}

/** One line in the fixed field order. Built field by field, so the order of the input's fields cannot matter. Pure. */
function digestedLine(line: DigestedIngredient) {
    const text = tidyOrNull(line.displayText);

    return {
        ...amountFields(line.quantity),
        unit: tidy(line.unit),
        food: text === null ? { id: line.foodLookupId } : { text },
        note: tidyOrNull(line.note),
        preparation: tidyOrNull(line.preparation),
    };
}

/**
 * The digest of a recipe's steps and ingredient lines. Pure, given a pure hash.
 *
 * @param content - The saved recipe. Order of steps and of lines counts.
 * @param hexDigest - SHA-256 in lower-case hex. Injected, because the apps bundle this package.
 * @returns The digest.
 * @throws {RangeError} When an amount is not one the column can hold.
 * @throws {z.ZodError} When the hash function does not answer 64 lower-case hex digits.
 */
export function contentDigest(content: DigestedContent, hexDigest: HexDigest): ContentDigest {
    const bytes = JSON.stringify({
        v: 1,
        lang: content.language,
        steps: content.steps.map(tidy).filter((step) => step !== ''),
        ingredients: content.ingredients.map(digestedLine),
    });

    return contentDigestSchema.parse(hexDigest(bytes));
}
