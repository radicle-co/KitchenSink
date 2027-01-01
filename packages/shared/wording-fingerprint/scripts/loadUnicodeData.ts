/**
 * The adapter from the pinned Unicode package to the data that the generator renders.
 *
 * @pattern Adapter
 */
import index from '@unicode/unicode-17.0.0';
import names from '@unicode/unicode-17.0.0/Names/index.mjs';
import lowercase from '@unicode/unicode-17.0.0/Simple_Case_Mapping/Lowercase/code-points.mjs';
import uppercase from '@unicode/unicode-17.0.0/Simple_Case_Mapping/Uppercase/code-points.mjs';

import type { Range, UnicodeData } from '../src/unicode17/renderTables.js';

/** A data module of the package: each range ends one past its last code point. */
interface RangesModule {
    readonly default: readonly { readonly begin: number; readonly end: number }[];
}

function isRangesModule(module: unknown): module is RangesModule {
    return typeof module === 'object' && module !== null && 'default' in module && Array.isArray(module.default);
}

/**
 * The ranges of one data module. The package ends a range one past its last code point.
 *
 * @sideEffect Imports a data module.
 */
async function rangesOf(folder: string): Promise<Range[]> {
    const specifier = `@unicode/unicode-17.0.0/${folder}/ranges.mjs`;
    const module: unknown = await import(specifier);

    if (!isRangesModule(module)) {
        throw new Error(`${specifier} does not export ranges.`);
    }

    return module.default.map(({ begin, end }): Range => [begin, end - 1]);
}

/**
 * The ranges of each value of a script property.
 *
 * @sideEffect Imports the data modules.
 */
async function rangesByName(property: 'Script' | 'Script_Extensions'): Promise<Map<string, Range[]>> {
    const entries = await Promise.all(
        index[property].map(async (name): Promise<[string, Range[]]> => [name, await rangesOf(`${property}/${name}`)]),
    );

    return new Map(entries);
}

/**
 * Read the pinned Unicode package into {@link UnicodeData}.
 *
 * @sideEffect Imports the data modules of `@unicode/unicode-17.0.0`.
 */
export async function loadUnicodeData(): Promise<UnicodeData> {
    return {
        letter: await rangesOf('General_Category/Letter'),
        mark: await rangesOf('General_Category/Mark'),
        number: await rangesOf('General_Category/Number'),
        decimalNumber: await rangesOf('General_Category/Decimal_Number'),
        unassigned: await rangesOf('General_Category/Unassigned'),
        defaultIgnorable: await rangesOf('Binary_Property/Default_Ignorable_Code_Point'),
        whiteSpace: await rangesOf('Binary_Property/White_Space'),
        control: await rangesOf('General_Category/Control'),
        punctuation: await rangesOf('General_Category/Punctuation'),
        symbol: await rangesOf('General_Category/Symbol'),
        script: await rangesByName('Script'),
        scriptExtensions: await rangesByName('Script_Extensions'),
        lowercase,
        uppercase,
        names,
    };
}
