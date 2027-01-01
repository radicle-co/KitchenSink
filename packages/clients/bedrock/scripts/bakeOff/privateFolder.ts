/**
 * The private folder of the test, and the one form its files take: one JSON value a line, only ever added to.
 */
import {
    appendFileSync,
    closeSync,
    existsSync,
    fstatSync,
    openSync,
    readFileSync,
    readSync,
    realpathSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import type { z } from 'zod';

import { BakeOffRefusal } from './refusal.js';

/**
 * @param folder - The folder a script was given.
 * @returns Its real path.
 * @throws {BakeOffRefusal} When it lies inside a git work tree, or others than its owner can read it.
 * @sideEffect Reads the file system.
 */
export function assertPrivateFolder(folder: string): string {
    const real = realpathSync(folder);

    for (let dir = real; ; dir = dirname(dir)) {
        if (existsSync(join(dir, '.git'))) {
            throw new BakeOffRefusal('the private folder lies inside a git work tree');
        }

        if (dir === dirname(dir)) {
            break;
        }
    }

    if ((statSync(real).mode & 0o077) !== 0) {
        throw new BakeOffRefusal('the private folder must have mode 700');
    }

    return real;
}

/**
 * Add one line, on the disk before this returns. A half line that a crash left is closed first, so that it cannot
 * swallow the new one.
 *
 * @sideEffect Writes to the file system.
 */
export function appendJsonLine(path: string, value: unknown): void {
    // One descriptor for the look and the write, so that no other file can take the path between them.
    const file = openSync(path, 'a+', 0o600);

    try {
        const { size } = fstatSync(file);
        const last = Buffer.alloc(1, '\n');

        if (size > 0) {
            readSync(file, last, 0, 1, size - 1);
        }

        const close = last.toString() === '\n' ? '' : '\n';

        appendFileSync(file, `${close}${JSON.stringify(value)}\n`, { flush: true });
    } finally {
        closeSync(file);
    }
}

/**
 * @returns A file that holds one JSON value, or `undefined` when it does not pass the schema.
 * @sideEffect Reads the file system.
 */
export function readJsonFile<Schema extends z.ZodType>(path: string, schema: Schema): z.output<Schema> | undefined {
    return schema.safeParse(parsedOrUndefined(readFileSync(path, 'utf8'))).data;
}

/** The lines of a file that read, and the numbers of those that do not. */
export interface JsonLines<T> {
    readonly rows: readonly T[];
    readonly unread: readonly number[];
}

/** `JSON.parse` whose failure carries nothing: its message can quote the text. */
function parsedOrUndefined(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * @returns Every line of the file that passes the schema, and the number of each one that does not. No file reads
 *   as an empty one.
 * @sideEffect Reads the file system.
 */
export function readJsonLines<Schema extends z.ZodType>(path: string, schema: Schema): JsonLines<z.output<Schema>> {
    const rows: z.output<Schema>[] = [];
    const unread: number[] = [];
    const lines = existsSync(path) ? readFileSync(path, 'utf8').split('\n') : [];

    lines.forEach((line, index) => {
        if (line === '') {
            return;
        }

        const parsed = schema.safeParse(parsedOrUndefined(line));

        if (parsed.success) {
            rows.push(parsed.data);
        } else {
            unread.push(index + 1);
        }
    });

    return { rows, unread };
}

/** A file that must stand and read. `name` is how a refusal calls it. */
export function requireJson<Schema extends z.ZodType>(path: string, schema: Schema, name: string): z.output<Schema> {
    const value = existsSync(path) ? readJsonFile(path, schema) : undefined;

    if (value === undefined) {
        throw new BakeOffRefusal(`${name} does not read`);
    }

    return value;
}

/** @sideEffect Writes a file that only its owner reads. */
export function writePrivate(path: string, text: string): void {
    writeFileSync(path, text, { mode: 0o600 });
}

/** @sideEffect As {@link writePrivate}. */
export function writeJson(path: string, value: unknown): void {
    writePrivate(path, JSON.stringify(value, null, 4));
}

/** @returns The rows as a file of one JSON value a line. Pure. */
export const jsonLinesOf = (rows: readonly unknown[]): string => rows.map((row) => `${JSON.stringify(row)}\n`).join('');

/**
 * @returns A file that may not be there yet: `undefined` then. Read without asking first, so that no check stands
 *   before a later write.
 * @throws {BakeOffRefusal} When the file is there and does not read.
 * @sideEffect Reads the file system.
 */
export function optionalJson<Schema extends z.ZodType>(
    path: string,
    schema: Schema,
    name: string,
): z.output<Schema> | undefined {
    try {
        const value = readJsonFile(path, schema);

        if (value === undefined) {
            throw new BakeOffRefusal(`${name} does not read`);
        }

        return value;
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            return undefined;
        }

        throw error;
    }
}
