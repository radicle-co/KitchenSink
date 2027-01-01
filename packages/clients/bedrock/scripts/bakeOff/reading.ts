/** `npm run bakeOff:reading -- <command> <private folder> …`: see `readingCommands.ts`. */
import { runReading } from './readingCommands.js';
import { isBakeOffRefusal } from './refusal.js';

/** Any other message can quote a recipe, so only its name is told. */
function toldOf(error: unknown): string {
    if (isBakeOffRefusal(error)) {
        return error.message;
    }

    return `failed: ${error instanceof Error ? error.name : 'unknown'}`;
}

try {
    runReading(process.argv.slice(2), (line) => {
        process.stdout.write(`${line}\n`);
    });
} catch (error) {
    process.stderr.write(`${toldOf(error)}\n`);
    process.exitCode = 1;
}
