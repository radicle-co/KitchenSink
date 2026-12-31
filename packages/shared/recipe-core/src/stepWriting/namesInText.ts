/** Stub. */
import type { OutputLanguage } from './outputLanguage.js';

/** A name of the list that stands in a text, at its place. */
export interface NameFound {
    readonly at: number;
    readonly name: string;
}

/** Stub. */
export function nameFinder(names: readonly string[], language: OutputLanguage): (text: string) => readonly NameFound[] {
    return () => (names.length > 0 && language.length > 0 ? [] : []);
}
