// @vitest-environment node
/**
 * `.github/scripts/previewAsked.sh`: the one place that decides whether a pull request ASKED for a web preview (the
 * label `preview`) and whether it MUST ask. Run as the real script with a `gh` on `PATH` that answers from JSON and
 * applies the script's own `--jq`, so the filters are exercised too.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { repoRoot } from './serviceSources.js';

const SCRIPT = path.join(repoRoot, '.github/scripts/previewAsked.sh');
const WEB = 'packages/apps/commise/web/src';

const GH_STUB = `#!/usr/bin/env bash
url='' filter='' paginate=''
while [ "$#" -gt 0 ]; do
    case "$1" in
        --jq) filter=$2; shift ;;
        --paginate) paginate=yes ;;
        repos/*) url=$1 ;;
    esac
    shift
done
case "$url" in
    */labels) answer=\${STUB_LABELS} ;;
    */files) answer=\${STUB_FILES} ;;
    *) exit 64 ;;
esac
[ "$answer" != fail ] || exit 1
printf '%s' "$answer" | jq -r "$filter"
# As gh does, a second page of files comes only when every page is asked for.
if [[ $url == */files && -n $paginate && -n \${STUB_NEXT_FILES:-} ]]; then
    printf '%s' "$STUB_NEXT_FILES" | jq -r "$filter"
fi
`;

interface Read {
    readonly labels?: readonly string[] | 'fail';
    readonly files?: readonly (string | { readonly filename: string; readonly previous_filename: string })[] | 'fail';
    readonly nextPage?: readonly string[];
    readonly pr?: string;
}

/**
 * Run the script over one pull request.
 *
 * @param read - What GitHub answers, and the pull request number (empty: not a pull request).
 * @returns The exit status and the printed lines.
 * @sideEffect Creates and removes a temp directory, spawns bash.
 */
function ask({ labels = [], files = [], nextPage = [], pr = '7' }: Read): {
    readonly status: number | null;
    readonly out: string;
} {
    const bin = mkdtempSync(path.join(tmpdir(), 'preview-asked-'));

    try {
        writeFileSync(path.join(bin, 'gh'), GH_STUB, { mode: 0o755 });

        // eslint-disable-next-line sonarjs/no-os-command-from-path -- bash is found on PATH in a developer shell and in CI
        const result = spawnSync('bash', [SCRIPT, 'radicle-co/KitchenSink', pr], {
            encoding: 'utf8',
            env: {
                PATH: `${bin}:${process.env['PATH'] ?? ''}`,
                STUB_NEXT_FILES: JSON.stringify(nextPage.map((filename) => ({ filename }))),
                STUB_LABELS: labels === 'fail' ? 'fail' : JSON.stringify(labels.map((name) => ({ name }))),
                STUB_FILES:
                    files === 'fail'
                        ? 'fail'
                        : JSON.stringify(files.map((f) => (typeof f === 'string' ? { filename: f } : f))),
            },
        });

        return { status: result.status, out: result.stdout };
    } finally {
        rmSync(bin, { recursive: true, force: true });
    }
}

const answer = (asked: boolean, must: boolean): string => `asked=${String(asked)}\nmust=${String(must)}\n`;

describe('previewAsked.sh', () => {
    it('reads the label `preview` as asked', () => {
        expect(ask({ labels: ['preview'] })).toEqual({ status: 0, out: answer(true, false) });
    });

    it('takes no other label for it', () => {
        expect(ask({ labels: ['preview-later', 'no preview'] }).out).toBe(answer(false, false));
    });

    it.each([
        `${WEB}/middleware.ts`,
        `${WEB}/lib/signInReturn.ts`,
        `${WEB}/lib/requireSignedIn.ts`,
        `${WEB}/lib/unauthorizedRedirect.ts`,
        `${WEB}/lib/publicPagePath.ts`,
        `${WEB}/lib/staticAssetPath.ts`,
        `${WEB}/app/appDocument.tsx`,
        `${WEB}/components/auth/SignInForm.tsx`,
        `${WEB}/app/[locale]/sign-in/[[...sign-in]]/page.tsx`,
        `${WEB}/app/[locale]/sign-up/page.tsx`,
        'packages/apps/commise/features/account/src/session/useSignOut.ts',
    ])('must ask for a change to %s', (file) => {
        expect(ask({ files: ['README.md', file] }).out).toBe(answer(false, true));
    });

    it.each([
        'packages/services/identity/src/auth/clerk.ts',
        'packages/infra/global/lib/network.ts',
        `${WEB}/components/authors/Byline.tsx`,
        `${WEB}/app/[locale]/recipes/page.tsx`,
        `${WEB}/components/auth/__tests__/SignInForm.tsx`,
        `${WEB}/components/auth/SignInForm.test.tsx`,
        `${WEB}/components/auth/README.md`,
    ])('need not ask for a change to %s', (file) => {
        expect(ask({ files: [file] }).out).toBe(answer(false, false));
    });

    it('reads every page of the changed files, not only the first', () => {
        expect(ask({ files: ['README.md'], nextPage: [`${WEB}/middleware.ts`] }).out).toBe(answer(false, true));
    });

    it('names only paths that exist, so a rename cannot quietly stop a sign-in change from asking', () => {
        const named = [...readFileSync(SCRIPT, 'utf8').matchAll(/(?:"\$web|packages\/apps)\/[^"'*|)\s]+/gu)].map(
            ([text]) => text.replace('"$web', WEB),
        );

        expect(named.filter((file) => !existsSync(path.join(repoRoot, file)))).toEqual([]);
        expect(named).toContain(`${WEB}/lib/requireSignedIn.ts`);
        expect(named).toContain(`${WEB}/app/[locale]/sign-in/`);
        expect(named).toContain('packages/apps/commise/features/account/src/session/');
    });

    it('must ask when a sign-in file is moved away', () => {
        const moved = { filename: `${WEB}/lib/elsewhere.ts`, previous_filename: `${WEB}/lib/signInReturn.ts` };

        expect(ask({ files: [moved] }).out).toBe(answer(false, true));
    });

    it('must ask with `mobile-e2e`, whose phone tests need the address', () => {
        expect(ask({ labels: ['mobile-e2e'] }).out).toBe(answer(false, true));
    });

    it('takes no other label for `mobile-e2e`', () => {
        expect(ask({ labels: ['no-mobile-e2e', 'mobile-e2e-old'] }).out).toBe(answer(false, false));
    });

    it('answers false twice for an event with no pull request, without reading anything', () => {
        expect(ask({ pr: '', labels: 'fail', files: 'fail' })).toEqual({ status: 0, out: answer(false, false) });
    });

    it.each([
        ['labels', { labels: 'fail' }],
        ['files', { labels: ['preview'], files: 'fail' }],
    ] as const)('fails, and prints no answer, when the %s cannot be read', (_what, read) => {
        const { status, out } = ask(read);

        expect(status).not.toBe(0);
        expect(out).toBe('');
    });
});
