/**
 * @module @kitchensink/docgen-components/classify — pure derivations over documentation TAGS.
 *
 * The kind of a component is read from its `@componentKind` tag, and this module never infers it. Nothing here
 * reads a component's layer out of prose or out of its code shape: a guess presented as a fact in generated
 * documentation is worse than an admitted gap.
 */
import { DocgenError } from './errors.js';
import type { ComponentKind, DocTag } from './model.js';

/** Raised when a component's `@componentKind` tag is not exactly one of the two allowed values. */
export class ComponentKindTagError extends DocgenError {
    public constructor(message: string) {
        super(message);
        this.name = 'ComponentKindTagError';
        Object.setPrototypeOf(this, ComponentKindTagError.prototype);
    }
}

/**
 * Type guard for {@link ComponentKindTagError}.
 *
 * @param error - Any thrown value.
 * @returns Whether it is a {@link ComponentKindTagError}.
 */
export function isComponentKindTagError(error: unknown): error is ComponentKindTagError {
    return error instanceof ComponentKindTagError;
}

/** The tag that declares a component's kind. */
export const KIND_TAG = 'componentKind';

/** Every kind, once: a `Record` over the union, so a new kind is a compile error until it is listed here. */
const KIND_TEXTS: Readonly<Record<ComponentKind, ComponentKind>> = { render: 'render', orchestration: 'orchestration' };

/** The closed set of values the tag may carry, by its text. */
const KIND_BY_TEXT = new Map<string, ComponentKind>();

for (const kind of Object.values(KIND_TEXTS)) {
    KIND_BY_TEXT.set(kind, kind);
}

/**
 * The kind a component declares, read from the tags of the JSDoc directly above it.
 *
 * ONE reader of the tag, so no caller parses it another way.
 *
 * @param tags - The tags of one component's own docblock, in source order.
 * @returns `render` or `orchestration`, or `null` when the block carries no kind tag.
 * @throws {ComponentKindTagError} For an unknown value, text after the value, or more than one kind tag.
 */
export function componentKindOf(tags: readonly DocTag[]): ComponentKind | null {
    const kindTags = tags.filter((tag) => tag.name === KIND_TAG);

    if (kindTags.length === 0) {
        return null;
    }

    const [only, ...rest] = kindTags;

    const kind = KIND_BY_TEXT.get(only.text);

    if (rest.length > 0 || kind === undefined) {
        const allowed = [...KIND_BY_TEXT.keys()].map((value) => `\`${value}\``).join(' or ');
        const found = kindTags.map((tag) => JSON.stringify(tag.text)).join(', ');

        throw new ComponentKindTagError(
            `@${KIND_TAG} takes exactly one of ${allowed} and nothing after it, ` +
                `and a component carries one tag; found ${found}`,
        );
    }

    return kind;
}

/**
 * The design patterns a component's documentation NAMES, via `@pattern` tags.
 *
 * Only the explicit tag counts. Matching pattern names out of prose was tried and rejected: "Provider",
 * "Command" and "State" occur constantly in ordinary sentences about React, so prose matching manufactures a
 * pattern register nobody wrote. An empty list here is a real finding against CLAUDE.md's requirement that a
 * component's JSDoc name the pattern it implements — and it stays a finding rather than being papered over.
 *
 * @param tagSets - Tag lists from every leaf of the component.
 * @returns The distinct pattern names, sorted.
 */
export function patternsFrom(tagSets: readonly (readonly DocTag[])[]): readonly string[] {
    const patterns = new Set<string>();

    for (const tags of tagSets) {
        for (const tag of tags) {
            if (tag.name === 'pattern' && tag.text !== '') {
                patterns.add(tag.text);
            }
        }
    }

    return [...patterns].sort();
}
