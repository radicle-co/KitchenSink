import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { ownerPage, type PageRecipe } from '../ownerPage.js';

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

const text = (dom: JSDOM): string => dom.window.document.body.textContent ?? '';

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

        const again = open(html, { ...dom.window.localStorage });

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
        expect(text(dom)).toContain('Tell us that the file is there.');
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
        expect(Object.keys({ ...dom.window.localStorage })).toStrictEqual([]);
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
});
