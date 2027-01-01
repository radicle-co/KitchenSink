/**
 * The owner's reading page: one local file that holds its recipes as data and may load or send nothing.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { readingCopyOf } from '@kitchensink/recipe-core/step-writing/reading-copy';

import { sha256Hex } from './digest.js';
import { markPair } from './markFacts.js';

export interface PageRecipe {
    readonly id: string;
    readonly title: string;
    readonly ingredients: readonly string[];
    readonly names: readonly string[];
    readonly servings?: string | undefined;
    readonly times?: string | undefined;
    readonly sourceSteps: readonly string[];
    readonly versionSteps: readonly string[];
}

/** The three answers he can give, the first of which has no note. */
export const OWNER_ANSWERS = ['Fine', 'Something is missing or wrong', 'I would not publish this'] as const;

const asset = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');

/** The source of a content security policy that allows this exact text. Pure. */
const allows = (text: string): string => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The letters and digits of a step. Signs and spaces written another way change no word he reads. Pure. */
const wordsOf = (step: string): string =>
    step
        // The copy reads these two as a degree sign and a C.
        .replace(/\u2070/gu, '°')
        .replace(/\u0421/gu, 'C')
        .normalize('NFKC')
        .replace(/[^\p{L}\p{N}]/gu, '');

/** What the page holds, and the digest its answers are known by. Pure. */
function dataOf(recipes: readonly PageRecipe[]): { readonly page: string; readonly json: string } {
    const shown = recipes.map(({ id, title, ingredients, names, servings, times, sourceSteps, versionSteps }) => ({
        id,
        title,
        ingredients,
        servings,
        times,
        altered: [...sourceSteps, ...versionSteps].some((step) => wordsOf(step) !== wordsOf(readingCopyOf(step))),
        ...markPair(sourceSteps, versionSteps, names, id),
    }));
    const page = sha256Hex(JSON.stringify(shown));

    // `<` as a JSON escape: no text can close the script element.
    return { page, json: JSON.stringify({ page, answers: OWNER_ANSWERS, recipes: shown }).replace(/</gu, '\\u003c') };
}

/** The digest of the page that `ownerPage` makes of these recipes. Pure. */
export function pageDigestOf(recipes: readonly PageRecipe[]): string {
    return dataOf(recipes).page;
}

/** @sideEffect Reads the page's own script and style. */
export function ownerPage(recipes: readonly PageRecipe[]): string {
    const script = asset('ownerPage.client.mjs');
    const style = asset('ownerPage.css');
    const policy = `default-src 'none'; script-src ${allows(script)}; style-src ${allows(style)}; base-uri 'none'; form-action 'none'`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Recipe reading</title>
<style>${style}</style>
</head>
<body>
<main id="app"></main>
<script type="application/json" id="data">${dataOf(recipes).json}</script>
<script>${script}</script>
</body>
</html>
`;
}
