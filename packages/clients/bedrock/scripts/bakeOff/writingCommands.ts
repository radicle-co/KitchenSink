/**
 * The commands of the writing half. Those that pay take the profile, the limit of money and the day of the look at
 * the log setting.
 *
 * @pattern Command
 */
import { parseArgs } from 'node:util';

import { checkPlants } from './checkPlants.js';
import { countAnswers } from './countAnswers.js';
import { CANDIDATES } from './candidates.js';
import { SET_PARTS, type SetPart } from './evaluationSet.js';
import { pairs, table } from './limitTable.js';
import { prepareNames } from './prepareNames.js';
import { BakeOffRefusal, required } from './refusal.js';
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

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>['values'];

const paid = (values: Values, folder: string) => ({
    folder,
    limitDollars: required(values['limit-dollars'], '--limit-dollars'),
    loggingChecked: values['logging-checked'],
    newLedger: values['new-ledger'] === true,
    alreadySpentDollars: values['already-spent'],
});

function oneModel(values: Values): string {
    if ((values.model?.length ?? 0) > 1) {
        throw new BakeOffRefusal('write takes one --model');
    }

    return required(values.model?.at(0), '--model');
}

function partOf(written: string | undefined): SetPart {
    const part = SET_PARTS.find((entry) => entry === written);

    if (part === undefined) {
        throw new BakeOffRefusal(`--part is one of ${SET_PARTS.join(', ')}`);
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
                    model: oneModel(values),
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
