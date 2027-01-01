/** The one way a script of the test ends: a refusal is told, any other error only by its name. */
import { isBakeOffRefusal } from './refusal.js';

/** Any other message can quote a recipe, so only the name of such an error is told. */
function toldOf(error: unknown): string {
    if (isBakeOffRefusal(error)) {
        return error.message;
    }

    return `failed: ${error instanceof Error ? error.name : 'unknown'}`;
}

/** @sideEffect Runs the command and writes to the terminal. */
export async function runScript(
    run: (argv: readonly string[], print: (line: string) => void) => void | Promise<void>,
): Promise<void> {
    try {
        await run(process.argv.slice(2), (line) => {
            process.stdout.write(`${line}\n`);
        });
    } catch (error) {
        process.stderr.write(`${toldOf(error)}\n`);
        process.exitCode = 1;
    }
}
