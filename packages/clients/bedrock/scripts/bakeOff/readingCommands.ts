/**
 * The reading half of the model test: the lists of 30, the readers' packs, the score, the owner's page and the end.
 * It prints ids and counts, never a text.
 *
 * @pattern Command
 */
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { ANSWERS_FILE } from './answerStore.js';
import { choiceList, ownerList, type Candidate30 } from './chooseRecipes.js';
import { sha256Hex } from './digest.js';
import { loadSet, readNames, recipeOf, type EvaluationSet, type SetPart } from './evaluationSet.js';
import { markFacts } from './markFacts.js';
import { OWNER_ANSWERS, ownerPage, pageDigestOf, type PageRecipe } from './ownerPage.js';
import { assertPrivateFolder, requireJson, writeJson, jsonLinesOf, writePrivate } from './privateFolder.js';
import {
    BUILT_FILE,
    HAND_FILE,
    JUDGED_FILE,
    KEY_FILE,
    kindSchema,
    listFile,
    listSchema,
    ownerAnswersSchema,
    PAGE_FILE,
    pageSchema,
    PAIRS_FILE,
    PLANTS_FILE,
    readJudged,
    readPairs,
    requireReadingName,
    readPlants,
} from './readingFiles.js';
import { buildComparisonPack, buildPack, type PackItem } from './readingPack.js';
import { BakeOffRefusal, required } from './refusal.js';
import { score } from './scoreCommands.js';
import { CONTROL_KINDS, type ReadingKind } from './scoreReading.js';

type Print = (line: string) => void;

/** The kinds of fault that every fault reading plants. */
const REQUIRED_PLANTS = ['too close', 'wrong order'] as const;
/** The controls of a comparison, of each kind. */
const CONTROLS_OF_A_KIND = 3;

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

const idsIn = (set: EvaluationSet, parts: readonly SetPart[]): ReadonlySet<string> =>
    new Set(parts.flatMap((part) => (set.parts.get(part) ?? []).map((recipe) => recipe.id)));

const judgedRows = ({ folder }: Command) => readJudged(folder);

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

function listNamed({ options }: Command): 'choice' | 'owner' {
    return required(z.enum(['choice', 'owner']).safeParse(options.list).data, '--list choice or owner');
}

function choose(command: Command): void {
    const list = listNamed(command);
    const path = join(command.folder, listFile(list));

    if (existsSync(path)) {
        throw new BakeOffRefusal(`the ${list} list stands already`);
    }

    const ids =
        list === 'choice'
            ? choiceList(poolOf(command, ['choosing', 'written']))
            : ownerList(poolOf(command, ['choosing', 'judging']).filter((recipe) => recipe.language === 'en'));

    if (ids.length === 0) {
        throw new BakeOffRefusal(`the ${list} list is empty`);
    }

    const digest = digestOf(ids);

    writeJson(path, { ids, digest });
    command.print(`${ids.join(' ')}\ndigest ${digest}`);
}

const digestOf = (ids: readonly string[]): string => sha256Hex(ids.join('\n'));

function listIds(command: Command): readonly string[] {
    const file = listFile(listNamed(command));
    const { ids, digest } = requireJson(join(command.folder, file), listSchema, file);

    if (digest !== digestOf(ids)) {
        throw new BakeOffRefusal(`${file} does not fit its digest`);
    }

    return ids;
}

/**
 * A comparison takes its controls and nothing else. A reading of faults takes none of them.
 *
 * @throws {BakeOffRefusal} When the planted answers do not fit the reading.
 */
function requirePlants(kind: 'reading' | 'compare', plants: ReturnType<typeof readPlants>): void {
    const countOf = (planted: string): number => plants.filter((plant) => plant.kind === planted).length;

    if (kind === 'compare') {
        const controlsOnly = plants.length === CONTROL_KINDS.length * CONTROLS_OF_A_KIND;

        if (!controlsOnly || !CONTROL_KINDS.every((control) => countOf(control) === CONTROLS_OF_A_KIND)) {
            throw new BakeOffRefusal(
                `a comparison takes ${String(CONTROLS_OF_A_KIND)} planted ones of each kind, ${CONTROL_KINDS.join(' and ')}, and no other`,
            );
        }

        return;
    }

    if (plants.length === 0) {
        throw new BakeOffRefusal('the reading has no planted fault');
    }

    const control = CONTROL_KINDS.find((planted) => countOf(planted) > 0);

    if (control !== undefined) {
        throw new BakeOffRefusal(`the kind ${control} belongs to a comparison`);
    }

    const absent = REQUIRED_PLANTS.find((planted) => countOf(planted) === 0);

    if (absent !== undefined) {
        throw new BakeOffRefusal(`the reading has no planted one of the kind ${absent}`);
    }
}

/** One pack is for one model and the 30 of the choice: a source that stood twice would tell which text it is. */
function requireOnePackOfChoice({ options }: Command, models: readonly string[]): void {
    if (models.length !== 1) {
        throw new BakeOffRefusal('a comparison takes one model');
    }

    if (options.list !== 'choice') {
        throw new BakeOffRefusal('a comparison takes --list choice');
    }
}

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
        return readPairs(folder).map(real);
    }

    const models = required(options.model, '--model');

    if (kind === 'compare') {
        requireOnePackOfChoice(command, models);
    }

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

    const plants = readPlants(folder, readingName(command));

    requirePlants(kind, plants);

    const silent = models.find((model) => !items.some((item) => item.model === model));

    if (silent !== undefined) {
        throw new BakeOffRefusal(`${silent} has no result to read`);
    }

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

function readingName({ name }: Command): string {
    return requireReadingName(required(name, 'the name of the reading'));
}

const readingFolder = (command: Command): string => join(command.folder, 'readings', readingName(command));

function pack(command: Command): void {
    const kind = required(kindSchema.safeParse(command.options.kind).data, '--kind');
    const target = readingFolder(command);

    if (existsSync(target)) {
        throw new BakeOffRefusal('this reading is packed already');
    }

    const build = kind === 'compare' ? buildComparisonPack : buildPack;
    const built = build(
        packItems(command, kind),
        (id) => {
            const { title, ingredients, steps, servings, times } = recipeOf(command.set, id);

            return { title, ingredients, steps, servings, times };
        },
        (bound) => randomInt(bound),
        randomBytes(3).toString('hex'),
    );

    mkdirSync(join(target, 'reader'), { recursive: true, mode: 0o700 });
    writePrivate(join(target, 'reader', 'pack.jsonl'), jsonLinesOf(built.pack));
    writeJson(join(target, KEY_FILE), { kind, items: built.key });
    command.print(`${String(built.pack.length)} results to read`);
}

function page(command: Command): void {
    if ([PAGE_FILE, BUILT_FILE].some((file) => existsSync(join(command.folder, file)))) {
        throw new BakeOffRefusal('the page stands already, and his answers belong to it');
    }

    const model = required(command.options.model?.at(0), '--model');
    const passed = passedBy(command, model);
    const names = namesOf(command);
    const recipes: PageRecipe[] = listIds(command).map((id) => {
        const { title, ingredients, steps, servings, times } = recipeOf(command.set, id);
        const versionSteps = required(passed.get(id), `a passed result of ${id}`).steps;

        return { id, title, ingredients, names: names(id), servings, times, sourceSteps: steps, versionSteps };
    });

    writePrivate(join(command.folder, PAGE_FILE), ownerPage(recipes));
    writeJson(join(command.folder, BUILT_FILE), { page: pageDigestOf(recipes), ids: recipes.map(({ id }) => id) });
    command.print(`${PAGE_FILE} holds ${String(recipes.length)} recipes`);
}

/** Removes what holds a result, once his answers are in a file: until then the page can be their only copy. */
function remove(command: Command): void {
    const { folder } = command;
    const answerFile = required(command.options['owner-answers'], '--owner-answers');
    const answers = requireJson(answerFile, ownerAnswersSchema, 'the answer file');
    const built = requireJson(join(folder, BUILT_FILE), pageSchema, BUILT_FILE);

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
        JUDGED_FILE,
        PAIRS_FILE,
        HAND_FILE,
        PAGE_FILE,
        ...readdirSync(folder).filter((file) => PLANTS_FILE.test(file)),
        ...(existsSync(readings) ? readdirSync(readings).map((name) => join('readings', name, 'reader')) : []),
    ];

    const kept = realpathSync(answerFile);

    const inside = (path: string): boolean => {
        const target = join(realpathSync(folder), path);

        return kept === target || kept.startsWith(`${target}${sep}`);
    };

    if (gone.some(inside)) {
        throw new BakeOffRefusal('the answer file lies among what is removed: move it first');
    }

    for (const path of gone) {
        rmSync(join(folder, path), { recursive: true, force: true });
    }

    command.print(`removed: ${gone.join(' ')}\nkept: the set, the cut, the names, the ledger, the lists and counts`);
}

const COMMANDS: ReadonlyMap<string, (command: Command) => void> = new Map([
    ['choose', choose],
    ['pack', pack],
    [
        'score',
        (command) => {
            score(readingFolder(command), command.options, command.print);
        },
    ],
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
