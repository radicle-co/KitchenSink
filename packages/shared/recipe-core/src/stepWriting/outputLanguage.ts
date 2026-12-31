/**
 * The language a written step is in: a primary language subtag, as the platform itself writes it.
 *
 * @pattern Value Object
 */
import { z } from 'zod';

const outputLanguageSchema = z
    .string()
    // `abort`: the canonical-form check below throws on a malformed tag.
    .regex(/^[a-z]{2,3}$/, { abort: true })
    .refine((tag) => Intl.getCanonicalLocales(tag)[0] === tag)
    .brand<'OutputLanguage'>();

/** A tag of 2 or 3 lower-case letters that is its own short form (`en`, never `eng` or `en-US`). */
export type OutputLanguage = z.infer<typeof outputLanguageSchema>;

/**
 * Parse a language tag.
 *
 * @param tag - The raw tag.
 * @returns The branded tag, or `undefined` when the tag is not the short form of a language. Pure.
 */
export function parseOutputLanguage(tag: string): OutputLanguage | undefined {
    return outputLanguageSchema.safeParse(tag).data;
}
