/** The test-change record's format (`docs/CODING_STANDARDS.md` section 7.1b). */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';
import { parseRecordFile, RECORD_KINDS } from './testChangeRecord.js';

const BLOB = 'a'.repeat(40);

describe('parseRecordFile', () => {
    it('reads each whole entry, bulleted and backticked or not', () => {
        const text = [
            '# Why',
            `- TEST-CHANGE: \`a.test.ts\` blob=${BLOB} (note)`,
            '',
            '- kind: skip',
            '- reason: flaky: tracked',
            '- coverage: b.test.ts',
            '- reviewer: qse',
            'TEST-CHANGE: c.test.ts blob=absent',
            'kind: delete',
            'reason: gone',
            'coverage: d.test.ts',
            'reviewer: staff',
        ].join('\n');

        expect(parseRecordFile(text)).toEqual([
            {
                path: 'a.test.ts',
                blob: BLOB,
                kind: 'skip',
                reason: 'flaky: tracked',
                coverage: 'b.test.ts',
                reviewer: 'qse',
            },
            {
                path: 'c.test.ts',
                blob: 'absent',
                kind: 'delete',
                reason: 'gone',
                coverage: 'd.test.ts',
                reviewer: 'staff',
            },
        ]);
    });

    it('reads `*` bullets and indented fields', () => {
        const text = `* TEST-CHANGE: a.test.ts blob=absent\n  * kind: delete\n  * reason: r\n  * coverage: c\n  * reviewer: qse\n`;

        expect(parseRecordFile(text)).toEqual([
            { path: 'a.test.ts', blob: 'absent', kind: 'delete', reason: 'r', coverage: 'c', reviewer: 'qse' },
        ]);
    });

    it('reads no record from a line without a blob', () => {
        const text = 'TEST-CHANGE: a.test.ts\nkind: skip\nreason: r\ncoverage: c\nreviewer: qse\n';

        expect(parseRecordFile(text)).toEqual([]);
    });

    it('takes no field from under a later heading', () => {
        const text = `TEST-CHANGE: a.test.ts blob=${BLOB}\nkind: skip\nreason: r\ncoverage: c\n## Next\nreviewer: qse\n`;

        expect(parseRecordFile(text)).toEqual([]);
    });

    it('lists the kinds the standard lists', () => {
        const standard = readFileSync(join(repoRoot, 'docs/CODING_STANDARDS.md'), 'utf8');
        const [, listed = ''] = /- `kind:` one of ([\w, ]+);/u.exec(standard) ?? [];

        expect(listed.split(', ')).toEqual([...RECORD_KINDS]);
    });
});
