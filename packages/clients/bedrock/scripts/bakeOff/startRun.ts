/**
 * The start of a paid run: everything that must hold is looked at before a client exists.
 */
import { z } from 'zod';

import {
    createBedrockConverseClient,
    createBedrockTransport,
    type BedrockConverseClient,
    type BedrockTransport,
    type BedrockTransportConfig,
} from '../../src/BedrockConverseClient.js';
import { isRefusedModelId } from '../../src/modelProvider.js';
import { openStore, type AnswerStore } from './answerStore.js';
import { CALL_SETTINGS } from './callSettings.js';
import { assertPrivateFolder } from './privateFolder.js';
import { BakeOffRefusal } from './refusal.js';
import { acquireRunLock, openLedger, parseDollars, parseLimit, type SpendLedger } from './spendLedger.js';

const PROFILE = 'kitchensink-agent-bedrock';

/**
 * ⛔ Never read from the environment: the owner's look at the log setting and the prices of the table belong to
 * this one region.
 */
const REGION = 'us-east-1';

/**
 * The only `AWS_` variables a run takes. Any other one can change the account or send the prompts to another host: a
 * key, a bearer token, an endpoint, a role, a credential or config file.
 */
const ALLOWED_AWS_VARIABLES = ['AWS_PROFILE', 'AWS_REGION', 'AWS_DEFAULT_REGION'];

/** What a script was asked to do, as written on its command line. */
export interface RunOptions {
    readonly folder: string;
    readonly limitDollars: string;
    readonly loggingChecked?: string | undefined;
    readonly newLedger: boolean;
    readonly alreadySpentDollars?: string | undefined;
    readonly modelIds: readonly string[];
}

/** What a paid run works with. */
export interface Run {
    readonly client: BedrockConverseClient;
    readonly ledger: SpendLedger;
    readonly store: AnswerStore;
    readonly limitMicros: number;
    readonly loggingChecked: string;
    /** The models that were checked: no other one is called. */
    readonly modelIds: readonly string[];
    close(): void;
}

function requireCredentials(env: Readonly<Record<string, string | undefined>>): void {
    if (env['AWS_PROFILE'] !== PROFILE) {
        throw new BakeOffRefusal(`AWS_PROFILE must be ${PROFILE}`);
    }

    const other = Object.keys(env).find((name) => name.startsWith('AWS_') && !ALLOWED_AWS_VARIABLES.includes(name));

    if (other !== undefined) {
        throw new BakeOffRefusal(`${other} stands in the environment; only the profile and the region may`);
    }
}

/** The day of the owner's look at the log setting: the profile has no right to ask AWS. */
function loggingCheckedOn(written: string | undefined): string {
    const date = z.iso.date().safeParse(written);

    if (!date.success) {
        throw new BakeOffRefusal('--logging-checked needs the day of the look at the log setting, as YYYY-MM-DD');
    }

    return date.data;
}

function requireAllowedModels(modelIds: readonly string[]): void {
    if (modelIds.length === 0) {
        throw new BakeOffRefusal('a run names its models');
    }

    const refused = modelIds.find(isRefusedModelId);

    if (refused !== undefined) {
        throw new BakeOffRefusal(`${refused} is an Anthropic model or names no provider`);
    }
}

/**
 * @param options - What the command line asked.
 * @param env - The environment of the process.
 * @param transportOf - Builds the transport; a test gives a fake one.
 * @returns The run, holding the lock until `close`.
 * @throws {BakeOffRefusal} Before any client exists.
 * @sideEffect Reads and writes the private folder, and constructs an SDK client.
 */
export function startRun(
    options: RunOptions,
    env: Readonly<Record<string, string | undefined>>,
    transportOf: (config: BedrockTransportConfig) => BedrockTransport = createBedrockTransport,
): Run {
    requireCredentials(env);
    requireAllowedModels(options.modelIds);

    const loggingChecked = loggingCheckedOn(options.loggingChecked);
    const limitMicros = parseLimit(options.limitDollars);
    const alreadySpent = options.alreadySpentDollars;
    const folder = assertPrivateFolder(options.folder);
    const release = acquireRunLock(folder);

    try {
        const ledger = openLedger(folder, {
            newLedger: options.newLedger,
            alreadySpentMicros: alreadySpent === undefined ? undefined : parseDollars(alreadySpent),
        });
        const store = openStore(folder);
        const { send } = transportOf({ region: REGION, requestTimeoutMs: CALL_SETTINGS.requestTimeoutMs });

        return {
            client: createBedrockConverseClient(send),
            ledger,
            store,
            limitMicros,
            loggingChecked,
            modelIds: options.modelIds,
            close: release,
        };
    } catch (error) {
        release();
        throw error;
    }
}
