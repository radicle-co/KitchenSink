/**
 * Rows for the whole-line English test (plan 0016, KTD4 and R2-2). Shared by the unit test and by the Hermes check, so
 * the phone engine runs the same rows as Node.
 */
export interface EnglishLineRow {
    readonly why: string;
    readonly line: string;
    readonly english: boolean;
}

const COMBINING_ACUTE = '́';

export const ENGLISH_LINE_ROWS: readonly EnglishLineRow[] = [
    { why: 'a plain English line', line: 'Roast for 40 minutes, until the juices run clear.', english: true },
    { why: 'a listed contraction', line: "Don't stir until golden.", english: true },
    { why: 'the typographic apostrophe', line: 'Don’t stir until golden.', english: true },
    { why: "a possessive 's is stripped", line: "Use the cook's knife.", english: true },
    { why: 'a hyphen makes two words', line: 'Bake until golden-brown.', english: true },
    { why: 'a hyphen with an unknown half', line: 'Bake until golden-xyzzy.', english: false },
    { why: 'a listed accented loanword', line: 'Sauté the onions for 5 minutes.', english: true },
    {
        why: 'the same loanword with a decomposed accent passes (NFC copy)',
        line: `Saute${COMBINING_ACUTE} the onions for 5 minutes.`,
        english: true,
    },
    { why: 'an accent that no listed word has', line: 'Sautée the onions for 5 minutes.', english: false },
    { why: 'a ligature is not folded (NFC, not NFKC)', line: 'Chop ﬁnely.', english: false },
    { why: 'a lone combining mark is not a word', line: `Bake ${COMBINING_ACUTE} for 5 minutes.`, english: false },
    { why: 'degrees with a space', line: 'Bake at 180 °C until golden.', english: true },
    { why: 'a space between the degree sign and the letter', line: 'Bake at 180 ° C until golden.', english: true },
    { why: 'a quoted word', line: "Bake until 'golden' brown.", english: true },
    { why: 'a quoted unknown word', line: "Bake until 'zorblax' brown.", english: false },
    {
        why: 'an emoji with a variation selector is not a word',
        line: 'Bake for 20 minutes \u{2764}\uFE0F until golden.',
        english: true,
    },
    {
        why: 'a keycap emoji sequence is not a word',
        line: 'Bake for 20 minutes 1\uFE0F\u20E3 until golden.',
        english: true,
    },
    { why: 'degrees with an F', line: 'Bake at 350 degrees F until golden.', english: true },
    { why: 'a decimal temperature', line: 'Reach 74.5 °C.', english: true },
    { why: 'degrees glued', line: 'Bake at 180°C until golden.', english: true },
    { why: 'Fahrenheit', line: 'Bake at 350 °F until golden.', english: true },
    { why: 'a glued temperature letter', line: 'Bake at 180C until golden.', english: true },
    { why: 'fraction glyphs', line: 'Simmer for 1½ hours, then ¼ hour more.', english: true },
    { why: 'a unit glued to its number', line: 'Bake for 10min until golden.', english: true },
    { why: 'emoji are not words', line: 'Bake for 20 minutes 🍗 until golden.', english: true },
    { why: 'number words', line: 'Bake for twenty-five minutes until golden.', english: true },
    { why: 'only numbers and units', line: '180 °C', english: false },
    { why: 'an empty line', line: '', english: false },
    { why: 'only an emoji', line: '🍗', english: false },
    { why: 'one unknown English-looking word', line: 'Bake the zorblax for 20 minutes until golden.', english: false },
    { why: 'French', line: 'Cuire 40 minutes, jusqu’à ce que le jus soit clair.', english: false },
    {
        why: 'French with a straight apostrophe',
        line: "Cuire 40 minutes, jusqu'à ce que le jus soit clair.",
        english: false,
    },
    { why: 'German', line: 'Backen Sie 25 min, bis goldbraun.', english: false },
    { why: 'Spanish', line: 'Hornear 30 min hasta que esté dorado.', english: false },
    { why: 'Italian', line: 'Cuocere 20 min fino a doratura.', english: false },
    { why: 'Portuguese', line: 'Asse 40 min até dourar.', english: false },
    { why: 'Dutch', line: 'Bak 25 min tot goudbruin.', english: false },
    { why: 'Finnish', line: 'Paista 20 min kunnes kullanruskea.', english: false },
    { why: 'Polish', line: 'Piecz 30 min do zrumienienia.', english: false },
    { why: 'Cyrillic', line: 'Варить 10 минут до готовности.', english: false },
    { why: 'Cyrillic words around English ones', line: 'Bake 10 минут until golden.', english: false },
    { why: 'CJK', line: '焼く 20 分 きつね色になるまで。', english: false },
    { why: 'RT4: French with English connectives', line: 'Faire dorer 10 minutes until golden.', english: false },
    {
        why: 'RT4: Spanish abbreviation with English connectives',
        line: 'Hornear 40 min, until golden.',
        english: false,
    },
    { why: 'RT4: a foreign aside in brackets', line: 'Bake for 25 minutes until golden (dorar bien).', english: false },
    { why: 'RT7: French imperative', line: 'Faire cuire 10 minutes until golden and crisp.', english: false },
    { why: 'RT7: romanised Hindi', line: 'Bhuno for 10 minute until golden ho jaye.', english: false },
    { why: 'RT7: Spanish with sin', line: 'Sofreír for 5 minutes until golden, sin quemar.', english: false },
    {
        why: 'a word that is English and French (pour): the rest is French',
        line: 'Pour 10 minutes de cuisson until golden.',
        english: false,
    },
    {
        why: 'a word that is English and Spanish (pan): the rest is Spanish',
        line: 'Hornear el pan 40 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and German (an): the rest is German',
        line: 'Backen an der Luft 25 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and Italian (in): the rest is Italian',
        line: 'Cuocere in forno 20 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and Portuguese (do): the rest is Portuguese',
        line: 'Retire do forno 20 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and French (four): the rest is French',
        line: 'Mettre au four 20 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and French (or): the rest is French',
        line: 'Cuire or doré 20 min until golden.',
        english: false,
    },
    {
        why: 'a word that is English and Spanish (no): the rest is Spanish',
        line: 'No dejar de remover 20 min until golden.',
        english: false,
    },
];
