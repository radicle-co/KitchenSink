/**
 * What a reader gets: sources and versions under neutral labels in a random order. What stands behind each label is a
 * second thing, which the reader never gets.
 */
import { hasStepText } from '@kitchensink/recipe-core/step-text';

import { BakeOffRefusal } from './refusal.js';
import type { ComparisonItem } from './scoreComparison.js';
import type { ControlKind, FaultKind, KeyItem } from './scoreReading.js';

/** One result to read: a real one, or one with a planted fault of the named kind. */
export interface PackItem {
    readonly recipeId: string;
    readonly model: string;
    readonly attempt: KeyItem['attempt'];
    readonly steps: readonly string[];
    readonly planted: FaultKind | ControlKind | null;
}

/** A source as a reader and the owner see it. */
interface Source {
    readonly title: string;
    readonly ingredients: readonly string[];
    readonly steps: readonly string[];
    readonly servings?: string;
    readonly times?: string;
}

interface Pack {
    readonly pack: readonly { readonly label: string; readonly source: Source; readonly version: readonly string[] }[];
    readonly key: readonly KeyItem<FaultKind | ControlKind>[];
}

/** Fisher-Yates. `below(n)` gives a whole number from 0 to n - 1. */
function shuffled<T>(items: readonly T[], below: (bound: number) => number): readonly T[] {
    const left = [...items];

    return items.flatMap(() => left.splice(below(left.length), 1));
}

/**
 * The items in a random order, each under its label.
 *
 * @throws {BakeOffRefusal} When there is nothing, or a planted recipe stands among the others too.
 */
function labelled(items: readonly PackItem[], below: (bound: number) => number, part: string) {
    if (items.length === 0) {
        throw new BakeOffRefusal('nothing to read');
    }

    const planted = new Set(items.filter((item) => item.planted !== null).map((item) => item.recipeId));
    const twice = items.find((item) => item.planted === null && planted.has(item.recipeId));

    if (twice !== undefined) {
        throw new BakeOffRefusal(`${twice.recipeId} is planted and stands among the others too`);
    }

    return shuffled(items, below).map((item, index) => ({
        ...item,
        label: `${part}-${String(index + 1).padStart(3, '0')}`,
    }));
}

const keyItemOf = ({ label, recipeId, model, attempt, planted }: PackItem & { readonly label: string }) => ({
    label,
    recipeId,
    model,
    attempt,
    planted,
});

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
    const read = labelled(items, below, part);

    return {
        pack: read.map(({ label, recipeId, steps }) => ({ label, source: sourceOf(recipeId), version: steps })),
        key: read.map(keyItemOf),
    };
}

/** One line of a comparison: two lists of steps for one recipe, and nothing that says which is whose. */
type ComparisonLine = Omit<Source, 'steps'> & {
    readonly label: string;
    readonly A: readonly string[];
    readonly B: readonly string[];
};

/** The steps in one form: a blank step, padding or a line break would show which list is the source. Pure. */
const plainSteps = (steps: readonly string[]): readonly string[] =>
    steps.filter(hasStepText).map((step) => step.replaceAll(/\s+/gu, ' ').trim());

/**
 * As {@link buildPack}, but the source steps and ours stand as `A` and `B`, on sides that the dice throw for each line.
 *
 * @throws {BakeOffRefusal} As {@link buildPack}, and when a recipe stands twice: its source would show itself.
 */
export function buildComparisonPack(
    items: readonly PackItem[],
    sourceOf: (recipeId: string) => Source,
    below: (bound: number) => number,
    part: string,
): {
    readonly pack: readonly ComparisonLine[];
    readonly key: readonly (Omit<ComparisonItem, 'planted'> & Pick<PackItem, 'planted'>)[];
} {
    const ordered = labelled(items, below, part);
    const twice = items.find((item, index) => items.findIndex((other) => other.recipeId === item.recipeId) < index);

    if (twice !== undefined) {
        throw new BakeOffRefusal(`${twice.recipeId} stands twice in one comparison`);
    }

    const read = ordered.map((item) => ({
        ...item,
        ours: below(2) === 0 ? ('A' as const) : ('B' as const),
    }));

    return {
        pack: read.map(({ label, recipeId, steps: version, ours }) => {
            const { steps, ...shown } = sourceOf(recipeId);
            const source = plainSteps(steps);
            const our = plainSteps(version);

            return { label, ...shown, A: ours === 'A' ? our : source, B: ours === 'A' ? source : our };
        }),
        key: read.map((item) => ({ ...keyItemOf(item), ours: item.ours })),
    };
}
