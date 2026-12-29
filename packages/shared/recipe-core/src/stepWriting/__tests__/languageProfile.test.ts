import { describe, expect, it } from 'vitest';

import { languageProfile } from '../languageProfile.js';
import { parseOutputLanguage } from '../outputLanguage.js';

/** The profile of a tag that the test knows to be well formed. */
function profileOf(tag: string): ReturnType<typeof languageProfile> {
    const language = parseOutputLanguage(tag);

    if (language === undefined) {
        throw new Error(`not a language tag: ${tag}`);
    }

    return languageProfile(language);
}

describe('languageProfile', () => {
    // Written by hand: a list taken from the platform would compare the platform with itself.
    it.each([
        ['es', 'Latn'],
        ['ja', 'Jpan'],
        ['ar', 'Arab'],
        ['th', 'Thai'],
        ['ru', 'Cyrl'],
        ['hi', 'Deva'],
        ['zh', 'Hans'],
        ['ko', 'Kore'],
        ['yue', 'Hant'],
    ])('gives %s the script %s', (tag, script) => {
        expect(profileOf(tag)?.script).toBe(script);
    });

    // The platform's segmenter takes these and silently cuts as if they were English.
    it.each(['xx', 'tlh', 'la', 'und'])('gives no profile for %s, a language the platform does not know', (tag) => {
        expect(profileOf(tag)).toBeUndefined();
    });

    it.each([
        ['es', 'Hierve el agua. Añade sal.', ['Hierve el agua.', 'Añade sal.']],
        ['ja', '水を沸かします。塩を加えます。', ['水を沸かします。', '塩を加えます。']],
        ['zh', '把水烧开。加盐。', ['把水烧开。', '加盐。']],
        ['yue', '煲滾水。落鹽。', ['煲滾水。', '落鹽。']],
        ['hi', 'पानी उबालें। नमक डालें।', ['पानी उबालें।', 'नमक डालें।']],
        ['ar', 'اغل الماء. أضف الملح.', ['اغل الماء.', 'أضف الملح.']],
        ['ru', 'Вскипятите воду. Посолите.', ['Вскипятите воду.', 'Посолите.']],
        ['ko', '물을 끓인다. 소금을 넣는다.', ['물을 끓인다.', '소금을 넣는다.']],
        // Greek asks with `;`, which only the Greek rules take for the end of a sentence.
        ['el', 'Έτοιμο; Σερβίρετε.', ['Έτοιμο;', 'Σερβίρετε.']],
    ])('cuts two sentences of %s', (tag, text, sentences) => {
        expect(profileOf(tag)?.sentencesOf(text)).toEqual(sentences);
    });

    it('gives no sentence for a text of white space', () => {
        expect(profileOf('es')?.sentencesOf(' \n ')).toEqual([]);
    });

    it('cuts words and leaves out spaces and signs', () => {
        expect(profileOf('es')?.wordsOf('Añade 2 huevos, ¡ya!')).toEqual(['Añade', '2', 'huevos', 'ya']);
    });

    // No spaces between words in these scripts.
    it.each([
        ['ja', '塩を加える。', ['塩', 'を', '加える']],
        ['th', 'ใส่เกลือลงในน้ำ', ['ใส่', 'เกลือ', 'ลง', 'ใน', 'น้ำ']],
    ])('cuts the words of %s', (tag, text, words) => {
        expect(profileOf(tag)?.wordsOf(text)).toEqual(words);
    });
});
