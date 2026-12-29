/**
 * The container widths, in rem, that the classes of a rendered tree change at.
 *
 * @param root - The rendered tree.
 * @returns Each width once, smallest first.
 */
export function containerLimitsOf(root: Element): readonly number[] {
    const limits = [...root.innerHTML.matchAll(/@min-\[(\d+)rem\]/gu)].map((match) => Number(match[1]));

    return [...new Set(limits)].sort((a, b) => a - b);
}
