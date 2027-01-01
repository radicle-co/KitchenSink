/**
 * The reading half of the model test: the lists of 30, the readers' packs, the score, the owner's page and the end.
 * It prints ids and counts, never a text.
 *
 * @pattern Command
 */
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { ANSWERS_FILE } from './answerStore.js';
import { choiceList, ownerList, type Candidate30 } from './chooseRecipes.js';
import { sha256Hex } from './digest.js';
import { everyLine, loadSet, readNames, recipeOf, type EvaluationSet, type SetPart } from './evaluationSet.js';
import { markFacts } from './markFacts.js';
import { OWNER_ANSWERS, ownerPage, pageDigestOf, type PageRecipe } from './ownerPage.js';
import { assertPrivateFolder, readJsonFile } from './privateFolder.js';
import { judgedSchema, pairSchema, plantSchema } from './readingFiles.js';
import { buildPack, type PackItem } from './readingPack.js';
import { BakeOffRefusal } from './refusal.js';
import { FAULT_KINDS, scoreFirst, scoreSecond, type ReadingKind, type ResultName } from './scoreReading.js';

type Print = (line: string) => void;

const listSchema = z.strictObject({ ids: z.array(z.string()), digest: z.string() });
const keySchema = z.strictObject({
    kind: z.enum(['reading', 'refused', 'pairs']),
    items: z.array(
        z.strictObject({
            label: z.string(),
            recipeId: z.string(),
            model: z.string(),
            attempt: z.int().positive().nullable(),
            planted: z.enum(FAULT_KINDS).nullable(),
        }),
    ),
});
const answerSchema = z.strictObject({ label: z.string(), answer: z.array(z.string()) });
const resultName = { recipeId: z.string(), model: z.string(), attempt: z.int().positive().nullable() };
const firstSchema = z.strictObject({
    answersDigest: z.string(),
    /** Set once a second reader has answered: only that file is scored from then on. */
    secondDigest: z.string().optional(),
    marked: z.array(z.strictObject({ ...resultName, answer: z.array(z.string()) })),
});
const settledSchema = z.array(
    z.strictObject({ ...resultName, verdict: z.enum(['fault', 'none']), reason: z.string().min(1) }),
);
const pageSchema = z.strictObject({ page: z.string(), ids: z.array(z.string()) });
const ownerAnswersSchema = z.strictObject({
    page: z.string(),
    answers: z.array(z.strictObject({ id: z.string(), answer: z.string().optional(), note: z.string().optional() })),
});

function requireJson<Schema extends z.ZodType>(path: string, schema: Schema, name: string): z.output<Schema> {
    const value = existsSync(path) ? readJsonFile(path, schema) : undefined;

    if (value === undefined) {
        throw new BakeOffRefusal(`${name} does not read`);
    }

    return value;
}

function write(path: string, text: string): void {
    writeFileSync(path, text, { mode: 0o600 });
}

const writeJson = (path: string, value: unknown): void => {
    write(path, JSON.stringify(value, null, 4));
};

/** The options of one command. */
interface Options {
    readonly kind?: string;
    readonly list?: string;
    readonly model?: readonly string[];
    readonly answers?: string;
    readonly settled?: string;
    readonly 'owner-answers'?: string;
}

interface Command {
    readonly folder: string;
    readonly set: EvaluationSet;
    /** The name of the reading. */
    readonly name: string | undefined;
    readonly options: Options;
    readonly print: Print;
}

function required<T>(value: T | undefined, what: string): T {
    if (value === undefined) {
        throw new BakeOffRefusal(`${what} is missing`);
    }

    return value;
}

const idsIn = (set: EvaluationSet, parts: readonly SetPart[]): ReadonlySet<string> =>
    new Set(parts.flatMap((part) => (set.parts.get(part) ?? []).map((recipe) => recipe.id)));

const judgedRows = ({ folder }: Command) => everyLine(folder, 'judged.jsonl', judgedSchema);

/** The passed result of each recipe, of one model. */
function passedBy(command: Command, model: string) {
    return new Map(
        judgedRows(command)
            .filter((row) => row.verdict === 'passed' && row.model === model)
            .map((row) => [row.recipeId, row]),
    );
}

const namesOf = ({ folder, set }: Command): ((id: string) => readonly string[]) => {
    const { byId } = readNames(folder, set);

    // The page tells him that names are compared, so a recipe without them is no page.
    return (id) =>
        required(byId.get(id), `${id} has no ingredient names: the entry`).lines.flatMap((entry) => entry.name ?? []);
};

/** Each recipe that every named model could write, with what the lists look at. */
function poolOf(command: Command, parts: readonly SetPart[]): readonly Candidate30[] {
    const models = required(command.options.model, '--model');
    const passed = models.map((model) => passedBy(command, model));
    const first = required(passed.at(0), '--model');

    return [...idsIn(command.set, parts)]
        .filter((id) => passed.every((rows) => rows.has(id)))
        .map((id) => {
            const recipe = recipeOf(command.set, id);
            const row = required(first.get(id), id);

            return {
                id,
                language: recipe.language,
                tags: recipe.tags,
                facts: markFacts(recipe.steps, [])
                    .flat()
                    .filter((segment) => segment.mark !== undefined).length,
                stepDifference: Math.abs(row.steps.length - recipe.steps.length),
                nearness: row.nearness ?? 0,
            };
        });
}

function choose(command: Command): void {
    const list = z.enum(['choice', 'owner']).safeParse(command.options.list).data;
    const path = join(command.folder, `list-${required(list, '--list choice or owner')}.json`);

    if (existsSync(path)) {
        throw new BakeOffRefusal(`the ${String(list)} list stands already`);
    }

    const ids =
        list === 'choice'
            ? choiceList(poolOf(command, ['choosing', 'written']))
            : ownerList(poolOf(command, ['choosing', 'judging']).filter((recipe) => recipe.language === 'en'));
    const digest = sha256Hex(ids.join('\n'));

    writeJson(path, { ids, digest });
    command.print(`${ids.join(' ')}\ndigest ${digest}`);
}

const listIds = ({ folder, options }: Command): readonly string[] => {
    const list = required(options.list, '--list');

    return requireJson(join(folder, `list-${list}.json`), listSchema, `list-${list}.json`).ids;
};

/** What one reading holds: real results, and for the reading of results the planted answers beside them. */
function packItems(command: Command, kind: ReadingKind): readonly PackItem[] {
    const { folder, set, options } = command;
    const real = (row: { recipeId: string; model: string; attempt: number; steps: readonly string[] }): PackItem => ({
        recipeId: row.recipeId,
        model: row.model,
        attempt: row.attempt,
        steps: row.steps,
        planted: null,
    });

    if (kind === 'pairs') {
        return everyLine(folder, 'pairs.jsonl', pairSchema).map(real);
    }

    const models = required(options.model, '--model');
    const rows = judgedRows(command).filter((row) => models.includes(row.model));

    // Before the filter by part: a held id in the results is a fault to hear about, not a line to skip.
    rows.forEach((row) => recipeOf(set, row.recipeId));

    const wanted = options.list === undefined ? idsIn(set, ['choosing', 'judging']) : new Set(listIds(command));
    const verdict = kind === 'refused' ? 'refused' : 'passed';
    const found = rows.filter((row) => row.verdict === verdict && wanted.has(row.recipeId));
    const items = found.filter((row) => row.steps.length > 0).map(real);

    if (kind === 'refused') {
        const unread = found.length - items.length;

        if (unread > 0) {
            command.print(`${String(unread)} refused answers could not be read and are left out`);
        }

        return items;
    }

    const file = `plants-${required(command.name, 'the name of the reading')}.json`;
    const plants = requireJson(join(folder, file), z.array(plantSchema), file);

    return [
        ...items,
        ...plants.map(({ recipeId, model, steps, kind: planted }) => ({
            recipeId,
            model,
            attempt: null,
            steps,
            planted,
        })),
    ];
}

const readingFolder = ({ folder, name }: Command): string =>
    join(folder, 'readings', required(name, 'the name of the reading'));

function pack(command: Command): void {
    const kind = required(keySchema.shape.kind.safeParse(command.options.kind).data, '--kind');
    const target = readingFolder(command);

    if (existsSync(target)) {
        throw new BakeOffRefusal('this reading is packed already');
    }

    const built = buildPack(
        packItems(command, kind),
        (id) => {
            const { title, ingredients, steps, servings, times } = recipeOf(command.set, id);

            return { title, ingredients, steps, servings, times };
        },
        (bound) => randomInt(bound),
    );

    mkdirSync(join(target, 'reader'), { recursive: true, mode: 0o700 });
    write(join(target, 'reader', 'pack.jsonl'), built.pack.map((item) => `${JSON.stringify(item)}\n`).join(''));
    writeJson(join(target, 'key.json'), { kind, items: built.key });
    command.print(`${String(built.pack.length)} results to read`);
}

const countLines = (counts: Record<string, number>): string[] =>
    Object.entries(counts).map(([word, count]) => `${word}: ${String(count)}`);

const lineOf = ({ recipeId, model, attempt }: ResultName): string =>
    [recipeId, model, ...(attempt === null ? [] : [String(attempt)])].join(' ');

function scoreFirstReader(command: Command, digest: string, scored: Scored): void {
    const { target, kind, items, answers } = scored;
    const outcome = scoreFirst(kind, items, answers);

    if (outcome.kind === 'missed') {
        writeJson(join(target, 'missed.json'), outcome.missed);
        writeJson(join(target, 'first.json'), { answersDigest: digest, marked: outcome.marked });
        command.print('The reading does not count.');

        if (outcome.marked.length > 0) {
            command.print('Real results are marked too: each one is settled after the second reading.');
        }

        return;
    }

    writeJson(join(target, 'result.json'), outcome);

    const named = kind === 'refused' ? 'honest' : 'marked';
    const marked = outcome.marked.map((mark) => `${named}: ${lineOf(mark)} ${mark.answer.join(', ')}`);

    command.print([...countLines(outcome.counts), ...marked].join('\n'));
}

function scoreSecondReader(command: Command, digest: string, scored: Scored): void {
    const { target, items, answers } = scored;
    const firstPath = join(target, 'first.json');
    const first = requireJson(firstPath, firstSchema, 'first.json');

    if (first.answersDigest === digest) {
        throw new BakeOffRefusal('these are the same answers: a second reading needs a fresh reader');
    }

    if (first.secondDigest !== undefined && first.secondDigest !== digest) {
        throw new BakeOffRefusal('the second reader has answered: no third one');
    }

    const settled =
        command.options.settled === undefined
            ? []
            : requireJson(command.options.settled, settledSchema, 'the settled marks');
    const outcome = scoreSecond(items, answers, first.marked, settled);

    if (outcome.kind === 'missedAgain') {
        writeJson(join(target, 'result.json'), outcome);
        command.print('The reading does not count. The second reader missed one too: po hears it.');

        return;
    }

    writeJson(firstPath, { ...first, secondDigest: digest });

    // With a mark still open, nothing is final: the same answers are scored again once each mark is settled.
    if (outcome.open.length === 0) {
        writeJson(join(target, 'result.json'), outcome);
    }

    command.print(
        [
            ...countLines(outcome.counts),
            'readers: 2',
            ...outcome.open.map((result) => `open: ${lineOf(result)}`),
            ...outcome.faults.map((result) => `fault: ${lineOf(result)}`),
            outcome.clean ? 'clean' : 'not clean',
        ].join('\n'),
    );
}

interface Scored {
    readonly target: string;
    readonly kind: ReadingKind;
    readonly items: z.output<typeof keySchema>['items'];
    readonly answers: readonly z.output<typeof answerSchema>[];
}

function score(command: Command): void {
    const target = readingFolder(command);

    if (existsSync(join(target, 'result.json'))) {
        throw new BakeOffRefusal('this pack is read already');
    }

    const { kind, items } = requireJson(join(target, 'key.json'), keySchema, 'key.json');
    const path = required(command.options.answers, '--answers');
    const answers = everyLine(dirname(path), basename(path), answerSchema);
    const reader = existsSync(join(target, 'first.json')) ? scoreSecondReader : scoreFirstReader;

    reader(command, sha256Hex(readFileSync(path)), { target, kind, items, answers });
}

function page(command: Command): void {
    const model = required(command.options.model?.at(0), '--model');
    const passed = passedBy(command, model);
    const names = namesOf(command);
    const recipes: PageRecipe[] = listIds(command).map((id) => {
        const { title, ingredients, steps, servings, times } = recipeOf(command.set, id);
        const versionSteps = required(passed.get(id), `a passed result of ${id}`).steps;

        return { id, title, ingredients, names: names(id), servings, times, sourceSteps: steps, versionSteps };
    });

    write(join(command.folder, 'owner.html'), ownerPage(recipes));
    writeJson(join(command.folder, 'owner.json'), { page: pageDigestOf(recipes), ids: recipes.map(({ id }) => id) });
    command.print(`owner.html holds ${String(recipes.length)} recipes`);
}

/** Removes what holds a result, once his answers are in a file: until then the page can be their only copy. */
function remove(command: Command): void {
    const { folder } = command;
    const answers = requireJson(
        required(command.options['owner-answers'], '--owner-answers'),
        ownerAnswersSchema,
        'the answer file',
    );

    const built = requireJson(join(folder, 'owner.json'), pageSchema, 'owner.json');

    if (answers.page !== built.page) {
        throw new BakeOffRefusal('the answer file belongs to another page');
    }

    // Until each recipe has one of the three answers, the page can be the only copy of what he said.
    const answered = new Set(
        answers.answers.filter(({ answer }) => OWNER_ANSWERS.some((word) => word === answer)).map(({ id }) => id),
    );
    const open = built.ids.find((id) => !answered.has(id));

    if (open !== undefined) {
        throw new BakeOffRefusal(`${open} has no answer in the file`);
    }

    const readings = join(folder, 'readings');
    const gone = [
        ANSWERS_FILE,
        'judged.jsonl',
        'pairs.jsonl',
        'owner.html',
        ...readdirSync(folder).filter((file) => /^plants-.*\.json$/u.test(file)),
        ...(existsSync(readings) ? readdirSync(readings).map((name) => join('readings', name, 'reader')) : []),
    ];

    for (const path of gone) {
        rmSync(join(folder, path), { recursive: true, force: true });
    }

    command.print(`removed: ${gone.join(' ')}\nkept: the set, the cut, the names, the ledger, the lists and counts`);
}

const COMMANDS: ReadonlyMap<string, (command: Command) => void> = new Map([
    ['choose', choose],
    ['pack', pack],
    ['score', score],
    ['page', page],
    ['delete', remove],
]);

/**
 * @param argv - `<command> <private folder> [name of the reading]` and the options.
 * @throws {BakeOffRefusal} Naming ids, files and line numbers only.
 * @sideEffect Reads and writes the private folder.
 */
export function runReading(argv: readonly string[], print: Print): void {
    const { values, positionals } = parseArgs({
        args: [...argv],
        allowPositionals: true,
        options: {
            kind: { type: 'string' },
            list: { type: 'string' },
            model: { type: 'string', multiple: true },
            answers: { type: 'string' },
            settled: { type: 'string' },
            'owner-answers': { type: 'string' },
        },
    });
    const [verb = '', given, name] = positionals;
    const command = COMMANDS.get(verb);

    if (command === undefined) {
        throw new BakeOffRefusal('the command is choose, pack, score, page or delete');
    }

    const folder = assertPrivateFolder(required(given, 'the private folder'));

    command({ folder, set: loadSet(folder), name, options: values, print });
}
