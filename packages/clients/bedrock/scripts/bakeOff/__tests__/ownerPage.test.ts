import { JSDOM } from 'jsdom';
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { ownerPage, type PageRecipe } from '../ownerPage.js';
import { ownerAnswersSchema } from '../readingFiles.js';

const HOSTILE = '</script><img src=x onerror="window.broke = true">';
const recipe = (id: string, over: Partial<PageRecipe> = {}): PageRecipe => ({
    id,
    title: `Soup ${id}`,
    ingredients: ['2 eggs'],
    sourceSteps: ['Boil 2 eggs.'],
    versionSteps: ['Boil 2 eggs for 9 min.'],
    names: ['eggs'],
    ...over,
});

function open(html: string, kept: Readonly<Record<string, string>> = {}): JSDOM {
    return new JSDOM(html, {
        runScripts: 'dangerously',
        url: 'https://page.test/',
        beforeParse: (window) => {
            Object.entries(kept).forEach(([key, value]) => {
                window.localStorage.setItem(key, value);
            });
        },
    });
}

/** What a browser kept for the page, as plain entries. */
const entriesOf = ({ window }: JSDOM): Record<string, string> =>
    Object.fromEntries(
        Array.from({ length: window.localStorage.length }, (_, index) => {
            const key = window.localStorage.key(index) ?? '';

            return [key, window.localStorage.getItem(key) ?? ''];
        }),
    );

// Only what is shown: the body also holds the page's data and script, with every sentence in them.
const text = (dom: JSDOM): string => dom.window.document.querySelector('#app')?.textContent ?? '';

function press(dom: JSDOM, name: string): void {
    const found = [...dom.window.document.querySelectorAll<HTMLElement>('button, label, a')].find(
        (element) => element.textContent === name,
    );

    if (found === undefined) {
        throw new Error(`no control "${name}"`);
    }

    found.click();
}

describe('ownerPage', () => {
    it('shows the name, the ingredients and both texts under the sentence, with nothing chosen', () => {
        const dom = open(ownerPage([recipe('e001', { servings: '4', times: '20 min' }), recipe('e002')]));

        expect(text(dom)).toContain('Recipe 1 of 2');

        for (const part of [
            'Soup e001',
            '2 eggs',
            '4',
            '20 min',
            'Boil 2 eggs.',
            'Boil 2 eggs for 9 min (missing on the other side, or there less often).',
        ]) {
            expect(text(dom)).toContain(part);
        }

        expect(dom.window.document.querySelectorAll('input:checked')).toHaveLength(0);
    });

    it('keeps three answers and the place after it is closed and opened again', () => {
        const html = ownerPage(['e001', 'e002', 'e003', 'e004'].map((id) => recipe(id)));
        const dom = open(html);

        press(dom, 'Fine');
        press(dom, 'Next');
        press(dom, 'Something is missing or wrong');
        press(dom, 'Next');
        press(dom, 'I would not publish this');
        press(dom, 'Next');

        const again = open(html, entriesOf(dom));

        expect(text(again)).toContain('Recipe 4 of 4');
        press(again, 'Back');
        expect(again.window.document.querySelector<HTMLInputElement>('input:checked')?.value).toBe(
            'I would not publish this',
        );
    });

    it('shows a fact that stands on one side only in another form, and says so', () => {
        const dom = open(ownerPage([recipe('e001')]));
        const only = [...dom.window.document.querySelectorAll('mark.one')];

        expect(only.map((mark) => mark.textContent)).toStrictEqual([
            '9 min (missing on the other side, or there less often)',
        ]);
        expect(text(dom)).toContain(
            'Marked: found on both sides. Dashed: missing on the other side, or there less often.',
        );
    });

    it('says on every recipe what the marks do not cover', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));
        const sentence =
            'We compare ingredient names, numbers in digits, and short units such as g, tbsp, min and °C. We do not compare unit words, such as cups or minutes, or numbers in words, such as three or half. So “20 minutes” and “20 seconds” look the same to us. Please read those yourself, and look for anything else that is missing or wrong.';

        expect(text(dom)).toContain(sentence);
        press(dom, 'Next');
        expect(text(dom)).toContain(sentence);
    });

    it('puts the focus on the name of the recipe it moves to', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));

        press(dom, 'Next');

        expect(dom.window.document.activeElement?.textContent).toBe('Soup e002');
    });

    it('leaves a note out of the saved file once the answer is Fine again', () => {
        const dom = open(ownerPage([recipe('e001')]));
        const saved: string[] = [];

        dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
            saved.push(decodeURIComponent(this.href));
        };

        press(dom, 'Something is missing or wrong');
        const note = dom.window.document.querySelector('textarea');

        if (note === null) {
            throw new Error('no note');
        }

        note.value = 'water';
        note.dispatchEvent(new dom.window.Event('input'));
        press(dom, 'Fine');
        press(dom, 'Next');
        press(dom, 'Save my answers');

        expect(saved[0]).toContain('"answer":"Fine"');
        expect(saved[0]).not.toContain('water"');
        expect(text(dom)).toContain('Tell us that the newest file is there.');
    });

    it('shows a note again when he comes back, and writes it into the saved file', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));
        const saved: string[] = [];

        dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
            saved.push(decodeURIComponent(this.href.slice(this.href.indexOf(',') + 1)));
        };

        press(dom, 'Something is missing or wrong');
        const note = dom.window.document.querySelector('textarea');

        if (note === null) {
            throw new Error('no note');
        }

        note.value = 'the water';
        note.dispatchEvent(new dom.window.Event('input'));
        press(dom, 'Next');
        press(dom, 'Back');
        expect(dom.window.document.querySelector('textarea')?.value).toBe('the water');

        press(dom, 'Next');
        press(dom, 'Next');
        press(dom, 'Save my answers');
        expect(ownerAnswersSchema.parse(JSON.parse(saved.join(''))).answers[0]?.note).toBe('the water');
    });

    it('opens a note for the last two answers only', () => {
        const dom = open(ownerPage([recipe('e001')]));

        press(dom, 'Fine');
        expect(dom.window.document.querySelector('textarea')).toBeNull();

        press(dom, 'Something is missing or wrong');
        expect(text(dom)).toContain('What did you see?');
        expect(dom.window.document.querySelector('textarea')).not.toBeNull();
    });

    it('names each recipe without an answer on the last page, as a link back to it', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));

        press(dom, 'Next');
        press(dom, 'Fine');
        press(dom, 'Next');
        expect(text(dom)).toContain('Save my answers');

        press(dom, 'Recipe 1: Soup e001');
        expect(text(dom)).toContain('Recipe 1 of 2');
    });

    // A write on load can put an older state over a newer one that the browser has not handed out yet.
    it('writes no answers when it is opened', () => {
        const dom = open(ownerPage([recipe('e001')]));
        expect(Object.keys(entriesOf(dom))).toStrictEqual([]);
    });

    it('says at once when the browser cannot keep the answers', () => {
        const dom = new JSDOM(ownerPage([recipe('e001')]), { runScripts: 'dangerously' });

        expect(text(dom)).toContain('This browser cannot keep your answers');
    });

    it('shows markup in a recipe as text, runs none of it, and holds no address', () => {
        const html = ownerPage([recipe('e001', { title: HOSTILE, versionSteps: [HOSTILE] })]);
        const dom = open(html);

        expect(text(dom)).toContain(HOSTILE);
        expect(dom.window.document.querySelector('img')).toBeNull();
        expect(html).not.toMatch(/https?:|\/\/[a-z]/iu);
        expect(html).toContain("default-src 'none'");
    });

    it('keeps an answer that another tab gave, when this one moves on or saves', () => {
        const html = ownerPage([recipe('e001'), recipe('e002')]);
        const first = open(html);
        const second = open(html);

        press(first, 'Fine');
        // One browser has one storage: the second tab finds what the first wrote.
        Object.entries(entriesOf(first)).forEach(([key, value]) => {
            second.window.localStorage.setItem(key, value);
        });
        press(second, 'Next');

        expect(Object.values(entriesOf(second)).join('')).toContain('"e001":{"answer":"Fine"}');
    });

    it('saves a file that the deletion can read', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));
        const saved: string[] = [];

        dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
            saved.push(decodeURIComponent(this.href.slice(this.href.indexOf(',') + 1)));
        };

        press(dom, 'I would not publish this');
        press(dom, 'Next');
        press(dom, 'Next');
        press(dom, 'Save my answers');

        expect(ownerAnswersSchema.parse(JSON.parse(saved.join(''))).answers.map(({ id }) => id)).toStrictEqual([
            'e001',
            'e002',
        ]);
    });

    it('allows by its policy exactly the script and the style that it holds', () => {
        const html = ownerPage([recipe('e001')]);
        const { document } = new JSDOM(html).window;
        const hashOf = (selector: string): string =>
            createHash('sha256')
                .update(document.querySelector(selector)?.textContent ?? '')
                .digest('base64');

        expect(html).toContain(`script-src 'sha256-${hashOf('script:not([type])')}'`);
        expect(html).toContain(`style-src 'sha256-${hashOf('style')}'`);
    });

    it('says it only on a recipe whose shown text is not exactly the original', () => {
        const sentence =
            'The text below is not exactly the original: links are left out. Please do not count that as a mistake.';
        const dom = open(ownerPage([recipe('e001', { sourceSteps: ['See www.example.com now.'] }), recipe('e002')]));

        expect(text(dom)).toContain(sentence);
        press(dom, 'Next');
        expect(text(dom)).not.toContain(sentence);
    });

    it('says after saving which of two files counts', () => {
        const dom = open(ownerPage([recipe('e001')]));
        dom.window.HTMLAnchorElement.prototype.click = () => undefined;

        press(dom, 'Next');
        press(dom, 'Save my answers');

        expect(text(dom)).toContain(
            'Saved as commise-recipe-answers.json in the download folder of your browser. If you saved before, the newest file can have a number after its name. Tell us that the newest file is there.',
        );
    });

    it('stays silent where only apostrophes, spaces or signs differ from the copy', () => {
        const dom = open(
            ownerPage([recipe('e001', { sourceSteps: ['Don’t  boil ２ eggs at 180˚C, 190⁰C or 200°\u0421.'] })]),
        );

        expect(text(dom)).not.toContain('not exactly the original');
    });

    it('keeps the newer answer when the browser refuses writes and still gives the old ones', () => {
        const dom = open(ownerPage([recipe('e001'), recipe('e002')]));
        const saved: string[] = [];

        dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
            saved.push(decodeURIComponent(this.href.slice(this.href.indexOf(',') + 1)));
        };

        press(dom, 'Fine');

        dom.window.Storage.prototype.setItem = () => {
            throw new Error('full');
        };

        press(dom, 'I would not publish this');
        press(dom, 'Next');
        press(dom, 'Fine');
        press(dom, 'Next');
        press(dom, 'Save my answers');

        expect(ownerAnswersSchema.parse(JSON.parse(saved.join(''))).answers.map(({ answer }) => answer)).toStrictEqual([
            'I would not publish this',
            'Fine',
        ]);
    });
});
