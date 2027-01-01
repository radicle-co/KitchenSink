/** `npm run bakeOff:reading -- <command> <private folder> …`: see `readingCommands.ts`. */
import { runReading } from './readingCommands.js';
import { isBakeOffRefusal } from './refusal.js';

try {
    runReading(process.argv.slice(2), (line) => {
        process.stdout.write(`${line}\n`);
    });
} catch (error) {
    // Any other message can quote a recipe, so only its name is told.
    const told = isBakeOffRefusal(error) ? error.message : `failed: ${error instanceof Error ? error.name : 'unknown'}`;

    process.stderr.write(`${told}\n`);
    process.exitCode = 1;
}
