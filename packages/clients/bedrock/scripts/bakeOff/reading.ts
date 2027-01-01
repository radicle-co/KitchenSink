/** `npm run bakeOff:reading -- <command> <private folder> …`: see `readingCommands.ts`. */
import { runScript } from './cli.js';
import { runReading } from './readingCommands.js';

await runScript(runReading);
