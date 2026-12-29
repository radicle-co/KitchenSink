import { describe, expect, it } from 'vitest';

import { parseOutputLanguage } from '../outputLanguage.js';

describe('parseOutputLanguage', () => {
    it.each(['es', 'ja', 'yue', 'ceb', 'sr', 'und', 'xx'])('takes %j, the short form of its own tag', (tag) => {
        expect(parseOutputLanguage(tag)).toBe(tag);
    });

    // `eng`, `iw`, `tl` and `cmn` have another short form, so a code that has another short form is refused.
    it.each(['eng', 'iw', 'tl', 'cmn'])('refuses %j, which has another short form', (tag) => {
        expect(parseOutputLanguage(tag)).toBeUndefined();
    });

    it.each(['', 'e', 'EN', 'En', 'en-US', 'en_US', 'zh-Hant', 'fooo', 'e1', ' en', 'en\n'])('refuses %j', (tag) => {
        expect(parseOutputLanguage(tag)).toBeUndefined();
    });
});
