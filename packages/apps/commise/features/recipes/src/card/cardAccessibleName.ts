import type { RecipeCardView } from './recipeCardView.js';

/** The status the card's badge draws: the one source of the word the name speaks. */
type CardStatus = RecipeCardView['badges']['status'];

/**
 * What a card's accessible name adds after its title: ", <status word>", nothing for a public card or an empty word.
 * The web link appends it as visually hidden text, so the visible title still starts the name (WCAG 2.5.3).
 *
 * @param title - The recipe title.
 * @param status - The badge's status and word (`badges.status`), so spoken and drawn cannot differ.
 * @returns The suffix, or an empty string.
 */
export function cardNameSuffix(title: string, status: CardStatus): string {
    if (status.status === 'public' || status.text === '') {
        return '';
    }

    return `${title.endsWith(',') ? '' : ','} ${status.text}`;
}

/**
 * The card's accessible name: "<title>, <status word>", the title alone for a public card (A11Y1 #555).
 *
 * @param title - The recipe title.
 * @param status - The badge's status and word (`badges.status`).
 * @returns The name both platforms give the card's control.
 */
export function cardAccessibleName(title: string, status: CardStatus): string {
    return `${title}${cardNameSuffix(title, status)}`;
}
