/** Inclusive: the first and the last code point. */
export type Range = readonly [first: number, last: number];

/** What the tables are made from, read from the pinned package. */
export interface UnicodeData {
    readonly letter: readonly Range[];
    readonly mark: readonly Range[];
    readonly number: readonly Range[];
    readonly decimalNumber: readonly Range[];
    readonly unassigned: readonly Range[];
    readonly defaultIgnorable: readonly Range[];
    readonly whiteSpace: readonly Range[];
    readonly control: readonly Range[];
    /** The Script property, by script name. */
    readonly script: ReadonlyMap<string, readonly Range[]>;
    /** Script_Extensions, by script name. */
    readonly scriptExtensions: ReadonlyMap<string, readonly Range[]>;
    /** Simple_Case_Mapping, to lower case. */
    readonly lowercase: ReadonlyMap<number, number>;
    /** Simple_Case_Mapping, to upper case. */
    readonly uppercase: ReadonlyMap<number, number>;
    readonly names: ReadonlyMap<number, string>;
}

export function renderTables(_data: UnicodeData, _confusablesText: string): Readonly<Record<string, string>> {
    return {};
}
