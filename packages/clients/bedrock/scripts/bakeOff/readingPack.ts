/**
 * What a reader gets: sources and versions under neutral labels in a random order. What stands behind each label is a
 * second thing, which the reader never gets.
 */
import { BakeOffRefusal } from './refusal.js';
import type { KeyItem } from './scoreReading.js';

/** One result to read: a real one, or one with a planted fault of the named kind. */
export interface PackItem {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt: KeyItem['attempt'];
    readonly steps: readonly string[];
    readonly planted: KeyItem['planted'];
}

/** A source as a reader and the owner see it. */
export interface Source {
    readonly title: string;
    readonly ingredients: readonly string[];
    readonly steps: readonly string[];
    readonly servings?: string | undefined;
    readonly times?: string | undefined;
}

interface Pack {
    readonly pack: readonly { readonly label: string; readonly source: Source; readonly version: readonly string[] }[];
    readonly key: readonly KeyItem[];
}

/** Fisher-Yates. `below(n)` gives a whole number from 0 to n - 1. */
function shuffled<T>(items: readonly T[], below: (bound: number) => number): readonly T[] {
    const left = [...items];

    return items.flatMap(() => left.splice(below(left.length), 1));
}

/**
 * @param items - Every result the reader gets, the planted ones among them.
 * @param sourceOf - The source of a recipe.
 * @param below - The dice of the order.
 * @param part - The part of each label that no other pack has: answers to another pack do not fit.
 * @throws {BakeOffRefusal} When there is nothing, or a planted recipe stands among the others too. Pure when `below`
 *     and `sourceOf` are.
 */
export function buildPack(
    items: readonly PackItem[],
    sourceOf: (recipeId: string) => Source,
    below: (bound: number) => number,
    part: string,
): Pack {
    if (items.length === 0) {
        throw new BakeOffRefusal('nothing to read');
    }

    const planted = new Set(items.filter((item) => item.planted !== null).map((item) => item.recipeId));
    const twice = items.find((item) => item.planted === null && planted.has(item.recipeId));

    if (twice !== undefined) {
        throw new BakeOffRefusal(`${twice.recipeId} is planted and stands among the others too`);
    }

    const labelled = shuffled(items, below).map((item, index) => ({
        ...item,
        label: `${part}-${String(index + 1).padStart(3, '0')}`,
    }));

    return {
        pack: labelled.map(({ label, recipeId, steps }) => ({ label, source: sourceOf(recipeId), version: steps })),
        key: labelled.map(({ label, recipeId, model, attempt, planted: kind }) => ({
            label,
            recipeId,
            model,
            attempt,
            planted: kind,
        })),
    };
}
