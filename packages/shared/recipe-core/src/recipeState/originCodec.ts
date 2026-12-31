/**
 * The origin codec: the ONE TypeScript statement of the mapping between `recipes.origin` and the old
 * `(source_type, source_kind, statement_kind)` triple (ADR-0104 Decision 2; KTD1, KTD5 and KTD7 of the origin expand plan).
 * The SQL twin is `recipe_origin_triple` in migration `recipe_origin`; the local e2e test `recipeOriginExpand.e2e.test.ts`
 * compares the two for all eight origins.
 *
 * recipe-service decodes `origin` to the triple the domain already speaks where a row is first read, so no policy, no wire
 * field and no client changes.
 *
 * @pattern Registry — {@link ORIGIN_STORED_SOURCE}, one row per {@link Origin} key; `satisfies` makes a missing value a build failure.
 * @pattern Codec — {@link encodeOrigin} and {@link decodeOrigin} are one mapping that refuses what it cannot represent, with one
 * exception that goes one way: {@link decodeOrigin} reads `commiseWritten` as a recipe with no stated source.
 */
import type { RecipeSourceKind, RecipeSourceType, RecipeStatementKind } from '../recipe.types.js';
import { Origin } from './recipeStateValues.js';

/** A recipe's source as the domain reads it: the triple the wire and every policy already use. */
export interface OriginSource {
    readonly sourceType: RecipeSourceType;
    readonly sourceKind: RecipeSourceKind | null;
    readonly statementKind: RecipeStatementKind | null;
}

/**
 * What `recipes.source_type` may store: the domain label plus `commise_written`, a STORAGE value only (003B writes it). The
 * domain's `RecipeSourceType` and `PRIVATE_ONLY_SOURCE_KEYS` do not gain it in this release (KTD6).
 */
export type StoredSource =
    OriginSource | { readonly sourceType: 'commise_written'; readonly sourceKind: null; readonly statementKind: null };

/** The stored string of one origin. */
export type OriginValue = (typeof Origin)[keyof typeof Origin];

/** The triple each origin is stored with, from ADR-0104 (the plan's KTD1 table). The inverse of {@link encodeOrigin}. */
export const ORIGIN_STORED_SOURCE = {
    ORIGIN_UNSTATED: { sourceType: 'user_created', sourceKind: null, statementKind: null },
    ORIGIN_OWN: { sourceType: 'user_created', sourceKind: null, statementKind: 'authored' },
    ORIGIN_PERSON: { sourceType: 'user_created', sourceKind: null, statementKind: 'fromPerson' },
    ORIGIN_PUBLIC_DOMAIN: { sourceType: 'imported_public', sourceKind: null, statementKind: null },
    ORIGIN_WEB_PAGE: { sourceType: 'imported_public', sourceKind: 'public_web', statementKind: 'source' },
    ORIGIN_BOOK: { sourceType: 'imported_physical', sourceKind: 'book', statementKind: 'source' },
    ORIGIN_PAID_SITE: { sourceType: 'imported_paid', sourceKind: 'paid_site', statementKind: 'source' },
    ORIGIN_COMMISE_WRITTEN: { sourceType: 'commise_written', sourceKind: null, statementKind: null },
} as const satisfies Record<keyof typeof Origin, StoredSource>;

/** A value or shape the codec has no origin for. */
export class UnmappedOriginError extends Error {
    /** What was refused: an origin string, or the triple as JSON. */
    public readonly value: string;

    public constructor(message: string, value: string) {
        super(message);
        this.name = 'UnmappedOriginError';
        this.value = value;
        Object.setPrototypeOf(this, UnmappedOriginError.prototype);
    }
}

/** Type guard for {@link UnmappedOriginError}. */
export function isUnmappedOriginError(error: unknown): error is UnmappedOriginError {
    return error instanceof UnmappedOriginError;
}

const isOriginKey = (name: string): name is keyof typeof Origin => name in Origin;

const ORIGIN_KEYS = Object.keys(Origin).filter(isOriginKey);

/**
 * The origin a triple is stored as. Fails closed: the two legacy shapes (`imported_physical` or `imported_paid` with no kind),
 * which SQL maps but nothing produces, and any shape no CHECK accepts, are refused rather than guessed.
 *
 * @param source - The recipe's source as the domain reads it.
 * @returns The `origin` value to write. Pure.
 * @throws {UnmappedOriginError} When no origin stores this shape.
 */
export function encodeOrigin(source: OriginSource): OriginValue {
    const key = ORIGIN_KEYS.find((candidate) => {
        const stored: StoredSource = ORIGIN_STORED_SOURCE[candidate];

        return (
            stored.sourceType === source.sourceType &&
            stored.sourceKind === source.sourceKind &&
            stored.statementKind === source.statementKind
        );
    });

    if (key === undefined || key === 'ORIGIN_COMMISE_WRITTEN') {
        // Only the triple: a wider caller object may carry a person's name or link, which must not reach a log.
        const { sourceType, sourceKind, statementKind } = source;

        throw new UnmappedOriginError(
            'No origin stores this source shape.',
            JSON.stringify({ sourceType, sourceKind, statementKind }),
        );
    }

    return Origin[key];
}

/**
 * The triple a stored origin reads as. `commiseWritten` has no triple of its own on the wire, so it reads as a recipe with no
 * stated source. {@link encodeOrigin} would write that triple back as `unstated`, so a write must name a source only when the
 * cook changes it.
 *
 * @param origin - A `recipes.origin` value.
 * @returns The triple. Pure.
 * @throws {UnmappedOriginError} For a value this release does not know.
 */
export function decodeOrigin(origin: string): OriginSource {
    const key = ORIGIN_KEYS.find((candidate) => Origin[candidate] === origin);
    const stored: StoredSource | undefined = key === undefined ? undefined : ORIGIN_STORED_SOURCE[key];

    if (stored === undefined) {
        throw new UnmappedOriginError('This origin has no mapping to a source in this release.', origin);
    }

    return stored.sourceType === 'commise_written' ? ORIGIN_STORED_SOURCE.ORIGIN_UNSTATED : stored;
}
