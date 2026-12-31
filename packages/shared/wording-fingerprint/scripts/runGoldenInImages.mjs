/**
 * Compute the golden set of the built package on the engines that run it: the base of the service's image and AWS's
 * Lambda image. It stages the package as production installs it (`dist`, with `prod.package.json` as its manifest) under
 * a `node_modules` outside the workspace, so nothing resolves back to `src`. Build the package first.
 *
 * @sideEffect Writes and removes a temporary directory, and runs Docker.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Each image and the Node binary in it. The Lambda image starts its runtime by default, so the entry point is named. */
const IMAGES = [
    ['node:24-slim', 'node'],
    ['public.ecr.aws/lambda/nodejs:24', '/var/lang/bin/node'],
];

const root = fileURLToPath(new URL('..', import.meta.url));
const stage = mkdtempSync(join(tmpdir(), 'wordingFingerprint'));
const installed = join(stage, 'node_modules', '@kitchensink', 'wording-fingerprint');

try {
    cpSync(join(root, 'dist'), join(installed, 'dist'), { recursive: true });
    cpSync(join(root, 'prod.package.json'), join(installed, 'package.json'));
    cpSync(join(root, 'scripts', 'checkInImage.mjs'), join(stage, 'checkInImage.mjs'));
    // The container may run as another user.
    chmodSync(stage, 0o755);

    for (const [image, node] of IMAGES) {
        console.log(`--- ${image}`);
        execFileSync(
            // eslint-disable-next-line sonarjs/no-os-command-from-path -- docker is found on PATH, in CI and by hand
            'docker',
            ['run', '--rm', '-v', `${stage}:/app:ro`, '-w', '/app', '--entrypoint', node, image, 'checkInImage.mjs'],
            { stdio: 'inherit' },
        );
    }
} finally {
    rmSync(stage, { recursive: true, force: true });
}
