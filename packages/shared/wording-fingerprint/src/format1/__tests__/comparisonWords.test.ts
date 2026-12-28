/**
 * The rules of format 1, one named test for each row. Every expected value is written as literal words, derived by hand
 * from the rule, and never made by the function. The folded form reads i and 1 as l and a zero as o.
 */
import { describe, expect, it } from 'vitest';

import { comparisonForm, comparisonWords } from '../comparisonWords.js';

/** A row: a name, a text and its words. */
type Row = readonly [name: string, text: string, words: readonly string[]];

function rows(all: readonly Row[]): void {
    it.each(all)('%s', (_name, text, words) => {
        expect(comparisonWords(text)).toEqual(words);
    });
}

describe('comparisonForm', () => {
    it('joins the words by one space', () => {
        expect(comparisonForm('Stir,  the soup!')).toBe('stlr the soup');
    });

    it('is empty for a text with no word', () => {
        expect(comparisonForm(' , ')).toBe('');
        expect(comparisonWords('')).toEqual([]);
    });
});

describe('step 1: a gap sign is a space', () => {
    rows([
        ['a Hangul filler', 'stir\u3164the', ['stlr', 'the']],
        ['each other filler', 'a\u115fb\u1160c\uffa0d', ['a', 'b', 'c', 'd']],
        ['a modifier apostrophe', 'don\u02bct', ['don', 't']],
        ['the capital of an apostrophe sign', 'don\ua78bt', ['don', 't']],
        ['a plain apostrophe', "don't", ['don', 't']],
        ['fillers for every space', 'stir\u3164the\u3164pan', ['stlr', 'the', 'pan']],
    ]);
});

describe('step 2: an unassigned code point is a unit of its own', () => {
    rows([
        ['between two letters', 'a\u0378b', ['a', '\u0378', 'b']],
        ['a noncharacter', 'a\uffffb', ['a', '\uffff', 'b']],
        ['not one that is default-ignorable', 'a\ufff0b', ['ab']],
        ['two lone surrogates that a removed character parts', 'x\ud835\u00ad\udc00y', ['x', 'y']],
        ['two that would join into an unassigned character', 'x\ud833\u00ad\udcfdy', ['x', 'y']],
    ]);
});

describe('step 3: invisible characters are removed', () => {
    rows([
        ['a soft hyphen', 'sim\u00admer', ['slmmer']],
        ['a control character', 'si\u0001m', ['slm']],
        ['a tatweel', '\u0645\u0640\u0644', ['\u0645\u0644']],
        ['an annotation anchor', 'a\ufff9b', ['ab']],
        ['the middle annotation character', 'a\ufffab', ['ab']],
        ['the last annotation character', 'a\ufffbb', ['ab']],
        ['not the object replacement character, which is a gap', 'a\ufffcb', ['a', 'b']],
        ['not a control character that is white space', 'a\u0085b', ['a', 'b']],
    ]);
});

describe('step 4: a mark that repeats in one run is dropped', () => {
    rows([
        ['the same mark twice', '\u0e02\u0e49\u0e49\u0e32\u0e27', ['\u0e02\u0e49', '\u0e32', '\u0e27']],
        ['two marks, one of them twice', '\u092c\u0323\u0335\u0323', ['\u092c\u0335\u0323']],
        ['thirty-one of one mark', `q${'\u0301'.repeat(31)}`, ['q']],
    ]);
});

describe('step 5: NFKD', () => {
    rows([
        ['full-width letters', 'ＳＯＵＰ', ['soup']],
        ['mathematical bold', '\u{1d401}ake', ['bake']],
        ['a fraction', '\u00bd', ['l', '2']],
    ]);
});

describe('step 6: steps 1, 3 and 4 again after NFKD', () => {
    rows([
        ['a tatweel that NFKD makes', '\ufe71x', ['x']],
        ['an apostrophe that NFKD makes', '\u0149 appel', ['n', 'appel']],
        ['and the same word typed', '\u2019n appel', ['n', 'appel']],
        ['a breve that NFKD splits off, typed twice', '\u0439\u0306', ['\u0439']],
        ['half-width kana', '\uff8a\uff9e\uff80\uff70', ['\u30d0', '\u30bf', '\u30fc']],
        ['two half-width kana with voicing marks', '\uff8a\uff9e\uff8a\uff9f', ['\u30d0', '\u30d1']],
    ]);
});

describe('step 7: the pinned lower case, and the final sigma as the sigma', () => {
    rows([
        ['Cyrillic', 'Варить', ['bapиtь']],
        ['Greek capitals', 'ΟΔΟΣ', ['oδoσ']],
        ['Greek small letters with a final sigma', 'οδος', ['oδoσ']],
        ['a capital I with a dot', '\u0130zmir', ['lzmlr']],
    ]);
});

describe('step 8: words and units', () => {
    rows([
        ['a script with no spaces gives each letter with its marks', 'ข้าว', ['ข้', 'า', 'ว']],
        ['a script with spaces gives a word', 'नमक का', ['नमक', 'का']],
        ['a loose mark is dropped', ' \u0301stir', ['stlr']],
        ['a sign that is no letter, mark or number is a gap', 'salt|pepper\ue000oil', ['salt', 'pepper', 'oll']],
        ['a letter with a look-alike row joins its run', '\u13dfake', ['cake']],
        ['a whole word in one look-alike script', '\ua4d0\ua4ee\ua4d7\ua4f0', ['bake']],
        ['two Burmese letters that look Latin are one unit', 'ဝင', ['oc']],
        ['a digit joins the run', 'ข้าว ๒0', ['ข้', 'า', 'ว', '2o']],
        ['a letter that names no script joins', 'a\u02bfb', ['a\u02bfb']],
        ['a number of one spaced and one other script joins', '\u0b95\u0bf0', ['\u0b95\u0bf0']],
        ['a listed script beside an unlisted one', 'кот\ua9b2\ua9a4', ['kot', '\ua9b2', '\ua9a4']],
    ]);

    it('gives Javanese phrases that differ in the last letter shared units', () => {
        expect(comparisonWords('ꦲꦤꦕ')).toEqual(['ꦲ', 'ꦤ', 'ꦕ']);
        expect(comparisonWords('ꦲꦤꦫ')).toEqual(['ꦲ', 'ꦤ', 'ꦫ']);
    });
});

describe('the script list: two words stay two words in each script with spaces', () => {
    rows([
        ['Arabic', 'ملح فلفل', ['ملح', 'فلفل']],
        ['Armenian', 'ձի մեկ', ['ձի', 'մեկ']],
        ['Bengali', 'ভাত ডাল', ['ভাত', 'ডাল']],
        ['Cyrillic', 'дом сыр', ['дom', 'cыp']],
        ['Devanagari', 'नमक का', ['नमक', 'का']],
        ['Ethiopic', 'ዳቦ ወጥ', ['ዳቦ', 'ወጥ']],
        ['Georgian', 'შავი პური', ['შავი', 'პური']],
        ['Greek', 'νερό ψωμί', ['vepo', 'ψωml']],
        ['Gujarati', 'ભાત દાળ', ['ભાત', 'દાળ']],
        ['Gurmukhi', 'ਦਾਲ ਚੌਲ', ['ਦਾਲ', 'ਚੌਲ']],
        ['Hangul', '김치 국', ['김치', '국']],
        ['Hebrew', 'מלח קמח', ['מלח', 'קמח']],
        ['Kannada', 'ಅನ್ನ ಸಾರು', ['ಅನ್ನ', 'ಸಾರು']],
        ['Latin', 'salt kale', ['salt', 'kale']],
        ['Malayalam', 'അരി പാൽ', ['അരി', 'പാൽ']],
        ['Oriya', 'ଭାତ ଡାଲି', ['ଭାତ', 'ଡାଲି']],
        ['Sinhala', 'බත් කිරි', ['බත්', 'කිරි']],
        ['Tamil', 'சாதம் பால்', ['சாதம்', 'பால்']],
        ['Telugu', 'అన్నం పప్పు', ['అన్నం', 'పప్పు']],
        ['Thaana', 'ސައި ކިރު', ['ސައި', 'ކިރު']],
    ]);

    rows([
        ['Tibetan is cut letter by letter', 'བོད་སྐད', ['བོ', 'ད', 'སྐ', 'ད']],
        ['Khmer is cut letter by letter', 'ភាសាខ្មែរ', ['ភា', 'សា', 'ខ្', 'មែ', 'រ']],
    ]);
});

describe('step 9: marks', () => {
    rows([
        ['every mark goes from a Latin letter', 'caf\u00e9 cafe\u0301 ano a\u00f1o', ['cafe', 'cafe', 'ano', 'ano']],
        ['from a Greek letter', '\u03ae \u03b7', ['h', 'h']],
        ['from the Cyrillic ie', 'ещё еще \u0450 \u00e8', ['eщe', 'eщe', 'e', 'e']],
        ['and from a number', 's0\u0302up', ['soup']],
        ['a stress mark goes from another Cyrillic letter', 'до\u0301ма дома', ['дoma', 'дoma']],
        ['a mark that composes with it stays', 'куќа кука', ['ky\u1e31a', 'kyka']],
        ['short i stays apart from i', '\u0439 \u0438', ['\u0439', '\u0438']],
        ['a stress mark goes after a mark that stays', '\u0439\u0301', ['\u0439']],
        ['a second mark is tried alone on the bare letter', '\u0438\u0306\u0300', ['\u0439\u0300']],
        ['and after the mark of yi', '\u0457\u0301 \u0457', ['l\u0308', 'l\u0308']],
        ['alef with madda stays apart from alef', '\u0622 \u0627', ['l\u0653', 'l']],
        ['an Arabic mark past the optional ones stays', '\u0628\u0656 \u0628\u065f', ['\u0628\u0656', '\u0628\u065f']],
        ['yi stays apart from the Cyrillic i', '\u0457 \u0456', ['l\u0308', 'l']],
        ['short u stays apart from u', '\u045e \u0443', ['y\u0306', 'y']],
        ['Chuvash a with breve', '\u04d1 \u0430', ['\u0103', 'a']],
        ['Tajik i with macron', '\u04e3 \u0438', ['\u04e3', '\u0438']],
        ['o with diaeresis', '\u04e7 \u043e', ['\u00f6', 'o']],
        ['i with grave', '\u045d \u0438', ['\u045d', '\u0438']],
        ['a mark that composes with nothing goes', '\u043a\u0345', ['k']],
        ['a stray mark stays outside Latin, Greek and Cyrillic', 'पा\u0335नी पानी', ['पा\u0335नी', 'पानी']],
        ['a vowel sign that is not optional stays', 'का की', ['का', 'की']],
        ['a Thai tone mark stays', 'ข้าว ขาว', ['ข้', 'า', 'ว', 'ข', 'า', 'ว']],
        ['pointed Arabic equals plain', 'مُحَمَّد محمد', ['محمد', 'محمد']],
    ]);

    it.each([0x64b, 0x64c, 0x64d, 0x64e, 0x64f, 0x650, 0x651, 0x652, 0x670])(
        'drops the optional Arabic point U+%s',
        (point) => {
            expect(comparisonWords(`\u0628${String.fromCodePoint(point)}`)).toEqual(['\u0628']);
        },
    );

    const HEBREW_POINTS = [
        ...Array.from({ length: 0x5bd - 0x591 + 1 }, (_, offset) => 0x591 + offset),
        0x5bf,
        0x5c1,
        0x5c2,
        0x5c4,
        0x5c5,
        0x5c7,
    ];

    it.each(HEBREW_POINTS)('drops the optional Hebrew point %i', (point) => {
        expect(comparisonWords(`\u05d2${String.fromCodePoint(point)}`)).toEqual(['\u05d2']);
    });

    rows([
        ['keeps the hamza', '\u0624 \u0648', ['\u0624', '\u0648']],
        ['keeps an Arabic sign above', '\u0628\u0610', ['\u0628\u0610']],
        ['keeps a Quranic mark', '\u0628\u06d6', ['\u0628\u06d6']],
    ]);
});

describe('step 10: digits, the Persian letters, look-alikes, then NFC', () => {
    rows([
        ['a Cyrillic capital that looks like B', '\u0412ake', ['bake']],
        ['a Cyrillic i inside a Latin word', 'st\u0456r the pan', ['stlr', 'the', 'pan']],
        ['Arabic-Indic digits', '\u0662\u0665\u0660 250', ['25o', '25o']],
        ['extended Arabic-Indic digits', '\u06f2\u06f5\u06f0', ['25o']],
        ['the Persian kaf and yeh', '\u06a9\u06cc\u06a9', ['\u0643\u064a\u0643']],
        ['a digit can equal a letter', '\u0661\u0660 \u0627\u0647', ['lo', 'lo']],
        ['Latin letters with a hook or a stroke', '\u0253\u0251\u0199e', ['bake']],
        ['several Latin letters in one', 'c\ua74fk', ['cook']],
        ['strokes', 's\u0167\u0268\u024d p\u0142yn \u00d8l \u0111o', ['stlr', 'plyn', 'ol', 'do']],
        ['letters by their name', '\u01ab\u027e\u023f\u2c61 \u0237\u025f\u1e9c', ['trsl', 'jjs']],
        ['more letters by their name', '\u2c65\ua7a9\u0255\ua7a5\u1d92', ['ascne']],
        ['the dotless i', 'k\u0131r kir', ['klr', 'klr']],
        ['i, l and 1, o and 0', 'tail tall s0up', ['tall', 'tall', 'soup']],
        ['NFC after the map', '\u304b\u034f\u3099', ['\u304c']],
    ]);
});

describe('texts that stay different', () => {
    rows([
        ['a rare Cyrillic letter that lost its row', '\u04bbot', ['\u04bbot']],
        ['two Arabic letters that look alike', '\u0641\u0649 \u0641\u064a', ['\u0641\u0649', '\u0641\u064a']],
        ['a look-alike with no ASCII target', '\u0253\u0251\u0199\u025b', ['bak\u025b']],
        ['rn and m', 'modem modern', ['modem', 'modern']],
        ['one Japanese letter more', '焼く 焼', ['焼', 'く', '焼']],
        ['one kana more', 'キノコ キコ', ['キ', 'ノ', 'コ', 'キ', 'コ']],
        ['a voiced kana', '\u304c \u304b', ['\u304c', '\u304b']],
        ['palochka and short i', '\u04cf \u0439', ['\u04cf', '\u0439']],
    ]);
});
