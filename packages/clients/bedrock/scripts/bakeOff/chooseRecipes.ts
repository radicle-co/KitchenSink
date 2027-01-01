/**
 * The two lists of 30: groups in order, each takes the best of what no group before it took.
 */

/** What a list looks at in one recipe. */
export interface Candidate30 {
    readonly id: string;
    readonly language: string;
    readonly tags: readonly string[];
    /** Amounts, times and temperatures in the source. */
    readonly facts: number;
    /** Between the number of our steps and the source's. */
    readonly stepDifference: number;
    /** The higher of the two wording measures, each divided by its limit. */
    readonly nearness: number;
}

export const LIST_LENGTH = 30;
const SAFETY_TAGS = ['safety1', 'safety2', 'safety3', 'safety4', 'safety5', 'safety6', 'safety7'] as const;

interface Group {
    /** How many the group takes; without one, whatever the list still lacks. */
    readonly size?: number;
    readonly takes?: (recipe: Candidate30) => boolean;
    readonly value: (recipe: Candidate30) => number;
    /** One for each of these before a second one. */
    readonly spread?: (recipe: Candidate30) => string;
}

/** The best first, the lower id on a tie; with `spread`, every first of its kind before any second. Pure. */
function ranked(pool: readonly Candidate30[], { value, spread }: Group): readonly Candidate30[] {
    const best = [...pool].sort((a, b) => value(b) - value(a) || a.id.localeCompare(b.id));

    if (spread === undefined) {
        return best;
    }

    const seen = new Map<string, number>();
    const turns = best.map((recipe) => {
        const turn = seen.get(spread(recipe)) ?? 0;

        seen.set(spread(recipe), turn + 1);

        return { recipe, turn };
    });

    turns.sort((a, b) => a.turn - b.turn);

    return turns.map(({ recipe }) => recipe);
}

function pickByGroups(pool: readonly Candidate30[], groups: readonly Group[]): readonly string[] {
    const taken = new Set<string>();

    for (const group of groups) {
        const left = pool.filter((recipe) => !taken.has(recipe.id) && (group.takes?.(recipe) ?? true));

        for (const recipe of ranked(left, group).slice(0, group.size ?? LIST_LENGTH - taken.size)) {
            taken.add(recipe.id);
        }
    }

    return [...taken];
}

const byFacts = (recipe: Candidate30): number => recipe.facts;

/** A safety group per category. A tag of a recipe that is not in English counts for none. */
const safetyGroups = (size: number): readonly Group[] =>
    SAFETY_TAGS.map((tag) => ({
        size,
        takes: (recipe) => recipe.language === 'en' && recipe.tags.includes(tag),
        value: byFacts,
    }));

/** The 30 that the two best models are read on. Pure. */
export function choiceList(pool: readonly Candidate30[]): readonly string[] {
    return pickByGroups(pool, [
        ...safetyGroups(2),
        {
            size: 6,
            takes: (recipe) => recipe.language !== 'en',
            value: byFacts,
            spread: (recipe) => recipe.language,
        },
        { value: byFacts },
    ]);
}

/** The owner's thirty: the hardest for a fact. Pure. */
export function ownerList(pool: readonly Candidate30[]): readonly string[] {
    return pickByGroups(pool, [
        ...safetyGroups(1),
        { size: 7, value: (recipe) => recipe.stepDifference },
        { size: 6, value: (recipe) => recipe.nearness },
        { value: byFacts },
    ]);
}
