/**
 * The bake-off stops itself. The message names ids, line numbers and money, never a recipe text: it goes to the
 * terminal.
 */
export class BakeOffRefusal extends Error {
    public constructor(message: string) {
        super(message);
        this.name = 'BakeOffRefusal';
        Object.setPrototypeOf(this, BakeOffRefusal.prototype);
    }
}

/** Type guard for {@link BakeOffRefusal}. */
export function isBakeOffRefusal(error: unknown): error is BakeOffRefusal {
    return error instanceof BakeOffRefusal;
}

/** @returns The value that an option or a lookup must have. Pure. */
export function required<T>(value: T | undefined, what: string): T {
    if (value === undefined) {
        throw new BakeOffRefusal(`${what} is missing`);
    }

    return value;
}
