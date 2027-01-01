/* global document, window */
'use strict';
const data = JSON.parse(document.getElementById('data').textContent);
const app = document.getElementById('app');
const ANSWERS = data.answers;
const FILE_NAME = 'commise-recipe-answers.json';
const KEY = `reading:${data.page}`;
// No prototype: a stored key can be any text.
const state = Object.create(null);
state.at = 0;
state.answers = Object.create(null);
let kept = true;

try {
    const { at = 0, answers } = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    state.at = at;
    Object.assign(state.answers, answers);
} catch {
    kept = false;
}

const warning = 'This browser cannot keep your answers. Do not close this page until you have saved them.';

/** Another tab writes the same answers: take what it kept, then change only the one recipe. */
function keep(id, part) {
    // Once a write failed, what is stored is old and this page's memory is the only copy.
    if (kept) {
        try {
            Object.assign(state.answers, JSON.parse(window.localStorage.getItem(KEY) ?? '{}').answers);
        } catch {
            // Nothing is kept that reads. The write below says so when it cannot write either.
        }
    }

    if (id) {
        state.answers[id] = { ...state.answers[id], ...part };
    }

    try {
        window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
        if (kept) {
            kept = false;
            show();
        }
    }
}

function make(tag, text, attributes = {}) {
    const element = document.createElement(tag);
    element.textContent = text;
    Object.assign(element, attributes);

    return element;
}

function button(text, onclick, disabled = false) {
    return make('button', text, { type: 'button', onclick, disabled });
}

function main(element) {
    element.className = 'main';

    return element;
}

function goTo(at) {
    state.at = at;
    keep();
    show();
    app.querySelector('h2').focus();
    window.scrollTo?.(0, 0);
}

function stepList(heading, steps) {
    const section = make('section', '');
    const list = make('ol', '');

    for (const segments of steps) {
        const item = make('li', '');

        for (const { text, mark } of segments) {
            if (!mark) {
                item.append(text);
                continue;
            }

            const shown = make('mark', text, { className: mark });
            // A long name may break over two lines; a number and its unit may not.
            shown.classList.toggle('wraps', text.length > 24);

            if (mark === 'one') {
                shown.append(
                    make('span', ' (missing on the other side, or there less often)', { className: 'unseen' }),
                );
            }

            item.append(shown);
        }

        list.append(item);
    }

    section.append(make('h3', heading), list);

    return section;
}

function header(recipe) {
    const head = make('header', '');
    const ingredients = make('ul', '');
    ingredients.append(...recipe.ingredients.map((line) => make('li', line)));
    ingredients.classList.toggle('columns', recipe.ingredients.length >= 7);
    head.append(make('h2', recipe.title, { tabIndex: -1 }));

    for (const [label, value] of [
        ['Servings', recipe.servings],
        ['Times', recipe.times],
    ]) {
        if (value) {
            head.append(make('p', `${label}: ${value}`));
        }
    }

    head.append(make('h3', 'Ingredients'), ingredients);

    return head;
}

function choices(recipe) {
    const box = make('fieldset', '');
    const note = make('div', '');
    const chosen = () => state.answers[recipe.id] ?? {};

    function showNote() {
        note.textContent = '';

        if (!chosen().answer || chosen().answer === ANSWERS[0]) {
            return;
        }

        const area = make('textarea', '', { id: 'note', rows: 3, value: chosen().note ?? '' });

        area.oninput = () => {
            keep(recipe.id, { note: area.value });
        };

        note.append(make('label', 'What did you see?', { htmlFor: 'note' }), area);
    }

    box.append(make('legend', 'Your answer'));

    for (const answer of ANSWERS) {
        const label = make('label', '');
        const radio = make('input', '', { type: 'radio', name: 'answer', value: answer });
        radio.checked = chosen().answer === answer;

        radio.onchange = () => {
            keep(recipe.id, { answer });
            showNote();
        };

        label.append(radio, answer);
        box.append(label);
    }

    showNote();
    box.append(note);

    return box;
}

function recipePage(recipe) {
    const pair = make('div', '', { className: 'pair' });
    pair.append(stepList('Source', recipe.source), stepList('Our version', recipe.version));

    const altered = recipe.altered
        ? [
              make(
                  'p',
                  'The text below is not exactly the original: links are left out. Please do not count that as a mistake.',
                  { className: 'limits' },
              ),
          ]
        : [];

    return [
        make('p', `Recipe ${state.at + 1} of ${data.recipes.length}`, { className: 'count' }),
        header(recipe),
        make(
            'p',
            'We compare ingredient names, numbers in digits, and short units such as g, tbsp, min and °C. We do not compare unit words, such as cups or minutes, or numbers in words, such as three or half. So “20 minutes” and “20 seconds” look the same to us. Please read those yourself, and look for anything else that is missing or wrong.',
            { className: 'limits' },
        ),
        make('p', 'Marked: found on both sides. Dashed: missing on the other side, or there less often.', {
            className: 'notice',
        }),
        ...altered,
        pair,
        choices(recipe),
    ];
}

function save() {
    keep();

    const answers = data.recipes.map(({ id }) => {
        const { answer, note } = state.answers[id] ?? {};

        // A note stays on the screen's side only: "Fine" has none.
        return { id, answer, note: answer === ANSWERS[0] ? undefined : note };
    });
    const link = make('a', '', { download: FILE_NAME });
    link.href = `data:application/json,${encodeURIComponent(JSON.stringify({ page: data.page, answers }))}`;
    link.click();
    document.getElementById('saved').textContent =
        `Saved as ${FILE_NAME} in the download folder of your browser. If you saved before, the newest file can have a number after its name. Tell us that the newest file is there.`;
}

function lastPage() {
    const open = data.recipes.flatMap((recipe, at) => (state.answers[recipe.id]?.answer ? [] : [{ recipe, at }]));
    const list = make('ul', '');

    for (const { recipe, at } of open) {
        const item = make('li', '');
        const link = make('a', `Recipe ${at + 1}: ${recipe.title}`, { href: '#' });

        link.onclick = (event) => {
            event.preventDefault();
            goTo(at);
        };

        item.append(link);
        list.append(item);
    }

    return [
        make('h2', open.length === 0 ? 'Every recipe has an answer' : 'These recipes have no answer yet', {
            tabIndex: -1,
        }),
        list,
        main(button('Save my answers', save)),
        make('p', '', { id: 'saved', role: 'status' }),
    ];
}

function show() {
    const recipe = data.recipes[state.at];
    const nav = make('nav', '');
    nav.append(button('Back', () => goTo(state.at - 1), state.at === 0));

    if (recipe) {
        nav.append(main(button('Next', () => goTo(state.at + 1))));
    }

    app.textContent = '';

    if (!kept) {
        app.append(make('p', warning, { className: 'warning', role: 'alert' }));
    }

    app.append(...(recipe ? recipePage(recipe) : lastPage()), nav);
}

show();
