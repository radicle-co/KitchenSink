/** The one way a script of the test ends: a refusal is told, any other error only by its name. */
import { isBakeOffRefusal } from './refusal.js';

/** @sideEffect Runs the command and writes to the terminal. */
export async function runScript(
    run: (argv: readonly string[], print: (line: string) => void) => void | Promise<void>,
): Promise<void> {
    try {
        await run(process.argv.slice(2), (line) => {
            process.stdout.write(`${line}\n`);
        });
    } catch (error) {
        // Any other message can quote a recipe, so only its name is told.
        const told = isBakeOffRefusal(error)
            ? error.message
            : `failed: ${error instanceof Error ? error.name : 'unknown'}`;

        process.stderr.write(`${told}\n`);
        process.exitCode = 1;
    }
}
