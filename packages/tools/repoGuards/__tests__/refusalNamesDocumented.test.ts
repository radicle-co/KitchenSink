/**
 * The refusal names are a contract (ADR-0111): the map in `readyGate.ts` and the list in the ADR must name the same
 * causes, so neither can gain or lose one alone.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const mapNames = (): string[] => {
    const source = readFileSync(join(ROOT, 'packages/tools/local-sandbox/src/maestroLanes/readyGate.ts'), 'utf8');
    const found = /export const REFUSAL_NEXT = \{([\s\S]*?)\} as const;/u.exec(source);
    const block = found === null ? '' : found[1];

    return [...block.matchAll(/^\s{4}(\w+):/gmu)].map((match) => match[1]);
};

const adrNames = (): string[] => {
    const adr = readFileSync(
        join(ROOT, 'docs/architecture/decisions/0111-a-device-run-starts-only-on-a-ready-pull-request.md'),
        'utf8',
    );

    return [...adr.matchAll(/^ +- `(\w+)`:/gmu)].map((match) => match[1]);
};

describe('the refusal names in readyGate.ts and ADR-0111', () => {
    it('read at least one name from each side, so an empty match cannot pass', () => {
        expect(mapNames().length).toBeGreaterThan(10);
        expect(adrNames().length).toBeGreaterThan(10);
    });

    it('are the same set', () => {
        const byName = (a: string, b: string): number => a.localeCompare(b);

        expect([...adrNames()].sort(byName)).toEqual([...mapNames()].sort(byName));
    });
});
