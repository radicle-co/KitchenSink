/**
 * The commands of the writing half: names, probe, write, count, pairs, limits and plants. `probe` and `write` are the
 * only ones that pay, and they take the profile, the limit of money and the day of the look at the log setting.
 *
 * @pattern Command
 */
import { parseArgs } from 'node:util';

import { checkPlants } from './checkPlants.js';
import { countAnswers } from './countAnswers.js';
import { CANDIDATES } from './candidates.js';
import type { SetPart } from './evaluationSet.js';
import { pairs, table } from './limitTable.js';
import { prepareNames } from './prepareNames.js';
import { BakeOffRefusal } from './refusal.js';
import { probeModels, writeAnswers, type WriteContext } from './writeAnswers.js';

const OPTIONS = {
    model: { type: 'string', multiple: true },
    part: { type: 'string' },
    id: { type: 'string', multiple: true },
    'limit-dollars': { type: 'string' },
    'logging-checked': { type: 'string' },
    'new-ledger': { type: 'boolean' },
    'already-spent': { type: 'string' },
    'with-limits': { type: 'boolean' },
    'second-judgement': { type: 'boolean' },
    reading: { type: 'string' },
} as const;

const PARTS: readonly SetPart[] = ['choosing', 'judging', 'planting', 'reserve', 'written'];

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'];

function required<T>(value: T | undefined, what: string): T {
    if (value === undefined) {
        throw new BakeOffRefusal(`${what} is missing`);
    }

    return value;
}

const paid = (values: Values, folder: string) => ({
    folder,
    limitDollars: required(values['limit-dollars'], '--limit-dollars'),
    loggingChecked: values['logging-checked'],
    newLedger: values['new-ledger'] === true,
    alreadySpentDollars: values['already-spent'],
});

function partOf(written: string | undefined): SetPart {
    const part = PARTS.find((entry) => entry === written);

    if (part === undefined) {
        throw new BakeOffRefusal(`--part is one of ${PARTS.join(', ')}`);
    }

    return part;
}

interface Asked {
    readonly values: Values;
    readonly folder: string;
    readonly context: WriteContext;
}

const COMMANDS: ReadonlyMap<string, (asked: Asked) => void | Promise<void>> = new Map([
    [
        'names',
        ({ folder, context }: Asked) => {
            prepareNames(folder, context.print);
        },
    ],
    [
        'probe',
        ({ values, folder, context }: Asked) =>
            probeModels(
                { ...paid(values, folder), modelIds: values.model ?? CANDIDATES.map((entry) => entry.invocationId) },
                context,
            ),
    ],
    [
        'write',
        ({ values, folder, context }: Asked) =>
            writeAnswers(
                {
                    ...paid(values, folder),
                    model: required(values.model?.at(0), '--model'),
                    part: partOf(values.part),
                    ids: values.id,
                    withLimits: values['with-limits'] === true,
                    secondJudgement: values['second-judgement'] === true,
                },
                context,
                new Date().toISOString().slice(0, 10),
            ),
    ],
    ['count', ({ folder, context }: Asked) => countAnswers(folder, context.print)],
    ['pairs', ({ folder, context }: Asked) => pairs(folder, context.print)],
    [
        'limits',
        ({ values, folder, context }: Asked) => table(folder, required(values.reading, '--reading'), context.print),
    ],
    [
        'plants',
        ({ values, folder, context }: Asked) =>
            checkPlants(folder, required(values.reading, '--reading'), context.print),
    ],
]);

/**
 * @param argv - `<command> <private folder>` and the options.
 * @throws {BakeOffRefusal} Naming ids, files, line numbers and money only.
 * @sideEffect Reads and writes the private folder; `probe` and `write` call Bedrock.
 */
export async function runWriting(
    argv: readonly string[],
    print: (line: string) => void,
    env: WriteContext['env'] = process.env,
    transportOf?: WriteContext['transportOf'],
): Promise<void> {
    const { values, positionals } = parseArgs({ args: [...argv], allowPositionals: true, options: OPTIONS });
    const [verb = '', folder] = positionals;
    const command = COMMANDS.get(verb);

    if (command === undefined) {
        throw new BakeOffRefusal(`the command is ${[...COMMANDS.keys()].join(', ')}`);
    }

    await command({ values, folder: required(folder, 'the private folder'), context: { env, print, transportOf } });
}
