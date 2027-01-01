/** `npm run bakeOff:writing -- <command> <private folder> …`: see `writingCommands.ts`. */
import { runScript } from './cli.js';
import { runWriting } from './writingCommands.js';

await runScript(runWriting);
