/**
 * How many written steps may stand for a source's steps: from half as many, rounded up, to twice as many and one.
 *
 * @param sourceCount - The number of source steps with text, from 1.
 * @returns The two ends, both allowed. Pure.
 */
export function stepCountRange(sourceCount: number): { readonly least: number; readonly most: number } {
    return { least: Math.ceil(sourceCount / 2), most: 2 * sourceCount + 1 };
}
